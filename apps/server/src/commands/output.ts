// Renders and exports: files on disk, plus the bytes for MCP image content.
import {
  EngineFailure,
  EPIC_NOTICE,
  EPIC_NOTICE_SHORT,
  InvalidInput,
  NAMED_VIEW_NAMES,
  NAMED_VIEWS,
  type CommandInputDecoded,
  type FrameRequest,
  type ImageFormat,
  type RenderInput,
} from '@exhuman/contracts'
import {readFile} from 'node:fs/promises'
import {join, parse} from 'node:path'
import * as Effect from 'effect/Effect'
import {checkGameGlb} from '../game-glb.ts'
import {inspectGlb} from '../glb.ts'
import * as Files from '../services/Files.ts'
import type {LiveSession} from '../services/LiveSession.ts'
import type {SessionHandlers} from './handler.ts'

const views: Readonly<Record<string, (typeof NAMED_VIEWS)[keyof typeof NAMED_VIEWS] | undefined>> = NAMED_VIEWS

export const stamp = () => new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, '').replace('T', '-')

interface Encoding {
  readonly format?: ImageFormat
  readonly quality?: number
  readonly settle?: boolean
  readonly live?: boolean
  readonly areas?: boolean
}

/** A view across the body, level enough for one scale to hold for all of it. */
const levelView = (view: string, angle: string | undefined, camera: typeof RenderInput.Type.camera): boolean => {
  if (camera) {
    const [x, y, z] = [0, 1, 2].map(i => camera.target[i]! - camera.position[i]!) as [number, number, number]
    return Math.abs(y) <= 0.12 * Math.hypot(x, y, z)
  }
  return !['top', 'bottom'].includes(angle ?? views[view]?.view ?? '') && views[view]?.crop !== 'feet'
}

export const renderOne = Effect.fnUntraced(function* (
  session: LiveSession,
  input: Omit<typeof RenderInput.Type, 'out' | 'rulers'> & {readonly rulers?: boolean},
  {format = 'png', ...encoding}: Encoding = {},
) {
  const named = Object.hasOwn(views, input.view) ? views[input.view] : undefined
  if (named === undefined && input.camera === undefined)
    return yield* new InvalidInput({
      reason: `Unknown view "${input.view}".`,
      hint: `Use one of: ${NAMED_VIEW_NAMES.join(', ')}, or pass --camera.`,
    })
  yield* session.setViewport(input.width, input.height)
  const {image, camera, settling, areas} = yield* session.renderStill({
    view: input.angle ?? named?.view ?? 'front',
    crop: input.crop ?? named?.crop ?? 'full',
    ...(input.camera !== undefined ? {camera: input.camera} : {}),
    width: input.width,
    height: input.height,
    transparent: input.transparent,
    ...(input.background !== undefined ? {background: input.background} : {}),
    ...(input.rulers ? {rulers: true} : {}),
    format,
    ...encoding,
  })
  return {image, camera, settling: Boolean(settling), ...(areas && {areas})}
})

/**
 * A preview frame: a render without a file. Frames are not journaled, written to disk or announced,
 * and do not wait for the hair to come to rest. A `live` one shows a drag as it stands, with the clothes
 * and hair that its edits left unfitted.
 */
export const renderFrame = (session: LiveSession, {format, quality, ...input}: FrameRequest, live = false) =>
  renderOne(session, {...input, transparent: false}, {format, quality, settle: false, live})

const round = (metres: number) => Math.round(metres * 1e4) / 1e4
const tenthsOfMm = ([x, y, z]: readonly [number, number, number]) => [round(x), round(y), round(z)] as const

const GAME_OPTIONS = ['bones', 'twistBones', 'lod', 'expressions', 'fullBody', 'hair', 'faceHair', 'textures'] as const

const CLIP_OPTIONS = ['clips', 'clip'] as const
const clipsOf = ({clips, clip}: CommandInputDecoded<'export'>) =>
  clips || clip !== undefined ? [...(clips ?? []), ...(clip !== undefined ? [clip] : [])] : undefined

const DEFAULT_TEXTURE_SIZE = 2048

/** `hero.glb` as `hero_LOD1.glb`, the suffix engines pair levels by. */
const levelPath = (path: string, level: number) => {
  const {dir, name, ext} = parse(path)
  return join(dir, `${name}_LOD${level}${ext || '.glb'}`)
}

/** From this deviation on, chains and glasses visibly break up near the camera. */
const COARSE_METRES = 0.005

/** What to know about a level the file itself cannot show: too many triangles, or too few to look good. */
const levelWarnings = (
  {level, target, triangles, deviation}: {level: number; target: number; triangles: number; deviation: number},
  full: number,
) => {
  const wanted = Math.round(target > 1 ? target : target * full)
  const warn = (code: string, message: string) => ({level, severity: 'warning' as const, code, message})
  return [
    ...(triangles > wanted * 1.05
      ? [
          warn(
            'lod_target',
            `LOD ${level} has ${triangles} triangles instead of ${wanted}: fewer would break its shape. Wear less, or choose simpler hair and clothes.`,
          ),
        ]
      : []),
    ...(deviation >= COARSE_METRES
      ? [
          warn(
            'lod_coarse',
            `LOD ${level} moves the surface by up to ${Math.round(deviation * 1000)} mm. Use it at a distance: small parts such as chains and glasses break up near the camera.`,
          ),
        ]
      : []),
  ]
}

const exportGame = Effect.fnUntraced(function* (
  session: LiveSession,
  cwd: string | undefined,
  input: CommandInputDecoded<'export'>,
) {
  const files = yield* Files.Files
  const {bones = 'mixamo', twistBones = false, expressions = true, lod = [1]} = input
  const clips = clipsOf(input)
  const {fullBody = false, textures = 'jpeg'} = input
  const bare = textures === 'none'
  const {hair = bare ? 'shell' : 'layered', faceHair = bare ? 'solid' : 'cards'} = input
  if (bare && !['shell', 'none'].includes(hair))
    return yield* new InvalidInput({
      reason: `"hair": "${hair}" draws the strands from a texture, and this export has none.`,
      hint: 'Use --hair shell or --hair none with --textures none.',
    })
  const resolution = input.resolution ?? DEFAULT_TEXTURE_SIZE
  const levels = yield* session.exportGame({
    resolution,
    bones,
    twistBones,
    expressions,
    fullBody,
    hair,
    faceHair,
    textures,
    lods: lod,
    ...(clips ? {clips} : {}),
  })
  const file = levels[0]
  if (!file)
    return yield* new EngineFailure({
      reason: 'The engine wrote no level of the game export.',
      stage: 'export',
      command: 'export',
    })
  const target = files.targetPath({
    kind: 'exports',
    session: session.name,
    out: input.out,
    cwd,
    fallback: `${file.name}.glb`,
  })
  const written = yield* Effect.forEach(levels, ({bytes, target: wanted, error}, level) =>
    Effect.gen(function* () {
      const path = levels.length > 1 ? levelPath(target, level) : target
      yield* files.write(path, bytes)
      session.emit('export', {path, format: input.format})
      const report = checkGameGlb(bytes, {bones, twistBones, expressions, resolution})
      return {report, summary: {level, path, bytes: bytes.length, target: wanted, deviation: error, ...report.counts}}
    }),
  )
  const first = written[0]!
  const problems = written.flatMap(({report, summary}) => [
    ...report.problems.map(problem => ({level: summary.level, ...problem})),
    ...levelWarnings(summary, file.triangles),
  ])
  const {meshNames, ...glb} = inspectGlb(file.bytes)
  return {
    path: first.summary.path,
    format: input.format,
    bytes: first.summary.bytes,
    notices: [EPIC_NOTICE, ...file.notices],
    glb: {...glb, meshNames: meshNames.slice(0, 40)},
    game: {
      bones,
      units: 'metres' as const,
      up: '+Y' as const,
      forward: '+Z' as const,
      height: first.report.height,
      lift: first.report.lift,
      hiddenSkin: first.report.hiddenSkin,
      expressions: first.report.expressions,
      materials: first.report.materials,
      extensions: first.report.extensions,
      lods: written.map(({summary}) => summary),
      valid: problems.every(problem => problem.severity !== 'error'),
      problems,
    },
  }
})

export const outputHandlers: SessionHandlers = {
  render: ({session, cwd}, input) =>
    Effect.gen(function* () {
      const files = yield* Files.Files
      if (input.rulers && !levelView(input.view, input.angle, input.camera))
        return yield* new InvalidInput({
          reason: 'Rulers need a level view: from above or below, one scale does not hold for the whole body.',
          hint: 'Use front, back, left or right.',
        })
      const {image, camera} = yield* renderOne(session, input)
      const fallback = `${stamp()}-${input.view.replace(/[^\w-]+/g, '_')}.png`
      const path = files.targetPath({kind: 'renders', session: session.name, out: input.out, cwd, fallback})
      yield* files.write(path, image.bytes)
      session.emit('render', {path, view: input.view})
      return {
        path,
        width: image.width,
        height: image.height,
        view: input.view,
        bytes: image.bytes.length,
        camera: {...camera, position: tenthsOfMm(camera.position), target: tenthsOfMm(camera.target)},
        notice: EPIC_NOTICE_SHORT,
        imageBase64: Buffer.from(image.bytes).toString('base64'),
      }
    }),
  'render.sheet': ({session, cwd}, input) =>
    Effect.gen(function* () {
      const files = yield* Files.Files
      const tiles = yield* Effect.forEach(input.views, view =>
        Effect.map(
          renderOne(session, {
            view,
            width: input.tileWidth,
            height: input.tileHeight,
            transparent: input.transparent,
            rulers: input.rulers && levelView(view, undefined, undefined),
            ...(input.background !== undefined ? {background: input.background} : {}),
          }),
          ({image}) => ({label: view, image}),
        ),
      )
      const sheet = yield* session.renderSheet({
        tiles,
        columns: input.columns ?? Math.min(5, tiles.length),
        tileWidth: input.tileWidth,
        tileHeight: input.tileHeight,
      })
      const fallback = `${stamp()}-sheet.png`
      const path = files.targetPath({kind: 'renders', session: session.name, out: input.out, cwd, fallback})
      yield* files.write(path, sheet.bytes)
      session.emit('render', {path, view: 'sheet'})
      return {
        path,
        width: sheet.width,
        height: sheet.height,
        views: input.views,
        bytes: sheet.bytes.length,
        notice: EPIC_NOTICE_SHORT,
        imageBase64: Buffer.from(sheet.bytes).toString('base64'),
      }
    }),
  'render.frames': ({session, cwd, call}, input) =>
    Effect.gen(function* () {
      const files = yield* Files.Files
      const {clip, count, from = 0, view} = input
      const {clip: shown} = (yield* call('pose.params', {})) as {
        clip: {id: string; time: number; playing: boolean} | null
      }
      const {clips} = (yield* call('catalog.list', {kind: 'clips'})) as {
        clips: {id: string; seconds: number; loop: boolean}[]
      }
      const entry = clips.find(({id}) => id === clip) ?? clips.find(({id}) => id.toLowerCase() === clip.toLowerCase())
      if (!entry)
        return yield* new InvalidInput({
          reason: `Unknown clip "${clip}".`,
          hint: `Use one of: ${clips.map(({id}) => id).join(', ')}, or make one with animation.make.`,
        })
      const to = Math.min(input.to ?? entry.seconds, entry.seconds)
      if (from >= to)
        return yield* new InvalidInput({
          reason: `--from ${from} is not before ${to}, where the frames end.`,
          hint: `${entry.id} is ${entry.seconds} s long.`,
        })
      // The end of a whole loop looks like its start.
      const steps = entry.loop && input.to === undefined ? count : Math.max(1, count - 1)
      const times = Array.from({length: count}, (_, i) => Math.round((from + ((to - from) * i) / steps) * 1000) / 1000)
      const tiles = yield* Effect.forEach(times, time =>
        Effect.gen(function* () {
          yield* call('animation.play', {clip: entry.id, time, play: false})
          const {image} = yield* renderOne(session, {
            view,
            ...(input.crop !== undefined ? {crop: input.crop} : {}),
            ...(input.angle !== undefined ? {angle: input.angle} : {}),
            ...(input.camera !== undefined ? {camera: input.camera} : {}),
            ...(input.background !== undefined ? {background: input.background} : {}),
            width: input.tileWidth,
            height: input.tileHeight,
            transparent: false,
          })
          return {label: `${time.toFixed(2)} s`, image}
        }),
      ).pipe(
        Effect.ensuring(
          Effect.ignore(
            shown
              ? call('animation.play', {clip: shown.id, time: shown.time, play: shown.playing})
              : call('animation.stop', {}),
          ),
        ),
      )
      const sheet = yield* session.renderSheet({
        tiles,
        columns: input.columns ?? Math.min(count, count > 8 ? Math.ceil(count / 2) : 8),
        tileWidth: input.tileWidth,
        tileHeight: input.tileHeight,
      })
      const fallback = `${stamp()}-${entry.id}.png`
      const path = files.targetPath({kind: 'renders', session: session.name, out: input.out, cwd, fallback})
      yield* files.write(path, sheet.bytes)
      session.emit('render', {path, view: 'frames'})
      return {
        path,
        clip: entry.id,
        seconds: entry.seconds,
        times,
        width: sheet.width,
        height: sheet.height,
        bytes: sheet.bytes.length,
        notice: EPIC_NOTICE_SHORT,
        imageBase64: Buffer.from(sheet.bytes).toString('base64'),
      }
    }),
  'render.compare': ({session, cwd}, {reference, area, height, out, ...input}) =>
    Effect.gen(function* () {
      const files = yield* Files.Files
      const source = Files.absolute(reference, cwd)
      const bytes = yield* Effect.tryPromise({
        try: () => readFile(source),
        catch: () =>
          new InvalidInput({
            reason: `Cannot read the reference picture ${source}.`,
            hint: 'Pass the path of a PNG, JPEG or WebP file.',
          }),
      })
      const {image} = yield* renderOne(session, {
        ...input,
        width: Math.round(height * 0.75),
        height,
        transparent: true,
      })
      const compared = yield* session.renderCompare({
        reference: new Uint8Array(bytes),
        render: image,
        height,
        ...(area !== undefined ? {area} : {}),
      })
      const path = files.targetPath({
        kind: 'renders',
        session: session.name,
        out,
        cwd,
        fallback: `${stamp()}-compare-${input.view}.png`,
      })
      yield* files.write(path, compared.image.bytes)
      session.emit('render', {path, view: 'compare'})
      return {
        path,
        width: compared.image.width,
        height: compared.image.height,
        view: input.view,
        overlap: compared.outline?.overlap ?? null,
        bands: compared.outline?.bands ?? [],
        ...(compared.refused === undefined
          ? {}
          : {
              note: `No outlines: ${compared.refused}. Put the person on a plain background, or point at them with --area.`,
            }),
        bytes: compared.image.bytes.length,
        notice: EPIC_NOTICE_SHORT,
        imageBase64: Buffer.from(compared.image.bytes).toString('base64'),
      }
    }),
  export: ({session, cwd}, input) =>
    Effect.gen(function* () {
      if (input.format === 'game') return yield* exportGame(session, cwd, input)
      const extra = [
        ...GAME_OPTIONS.filter(key => input[key] !== undefined),
        ...(input.format === 'animation' ? [] : CLIP_OPTIONS.filter(key => input[key] !== undefined)),
      ]
      if (extra.length)
        return yield* new InvalidInput({
          reason: `${extra.map(key => `"${key}"`).join(', ')} only applies to a game export, not to ${input.format}.`,
          hint: 'Use export game, or leave the option out.',
        })
      const files = yield* Files.Files
      const file =
        input.format === 'project'
          ? {...(yield* session.saveProject), notices: []}
          : yield* session.exportFile(input.format, input.resolution, clipsOf(input))
      const path = files.targetPath({
        kind: 'exports',
        session: session.name,
        out: input.out,
        cwd,
        fallback: file.name,
      })
      yield* files.write(path, file.bytes)
      session.emit('export', {path, format: input.format})
      const notices = file.notices ?? []
      const written = {
        path,
        format: input.format,
        bytes: file.bytes.length,
        notices: input.format === 'csv' ? notices : [EPIC_NOTICE, ...notices],
      }
      if (!file.name.endsWith('.glb')) return written
      const {meshNames, ...glb} = inspectGlb(Buffer.from(file.bytes))
      return {...written, glb: {...glb, meshNames: meshNames.slice(0, 40)}}
    }),
}
