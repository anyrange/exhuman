// Renders and exports: files on disk, plus the bytes for MCP image content.
import {
  EPIC_NOTICE,
  InvalidInput,
  NAMED_VIEW_NAMES,
  NAMED_VIEWS,
  type FrameRequest,
  type ImageFormat,
  type RenderInput,
} from '@exhuman/contracts'
import * as Effect from 'effect/Effect'
import {inspectGlb} from '../glb.ts'
import * as Files from '../services/Files.ts'
import type {LiveSession} from '../services/LiveSession.ts'
import type {SessionHandlers} from './handler.ts'

const views: Readonly<Record<string, (typeof NAMED_VIEWS)[keyof typeof NAMED_VIEWS] | undefined>> = NAMED_VIEWS

const stamp = () => new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, '').replace('T', '-')

interface Encoding {
  readonly format?: ImageFormat
  readonly quality?: number
  readonly settle?: boolean
}

const renderOne = Effect.fnUntraced(function* (
  session: LiveSession,
  input: Omit<typeof RenderInput.Type, 'out'>,
  {format = 'png', ...encoding}: Encoding = {},
) {
  const named = Object.hasOwn(views, input.view) ? views[input.view] : undefined
  if (named === undefined && input.camera === undefined)
    return yield* new InvalidInput({
      reason: `Unknown view "${input.view}".`,
      hint: `Use one of: ${NAMED_VIEW_NAMES.join(', ')}, or pass --camera.`,
    })
  yield* session.setViewport(input.width, input.height)
  const {image, camera, settling} = yield* session.renderStill({
    view: input.angle ?? named?.view ?? 'front',
    crop: input.crop ?? named?.crop ?? 'full',
    ...(input.camera !== undefined ? {camera: input.camera} : {}),
    width: input.width,
    height: input.height,
    transparent: input.transparent,
    ...(input.background !== undefined ? {background: input.background} : {}),
    format,
    ...encoding,
  })
  return {image, camera, settling: Boolean(settling)}
})

/**
 * A preview frame: a render without a file. Frames are not journaled, written to disk or announced,
 * and do not wait for the hair to come to rest.
 */
export const renderFrame = (session: LiveSession, {format, quality, ...input}: FrameRequest) =>
  renderOne(session, {...input, transparent: false}, {format, quality, settle: false})

export const outputHandlers: SessionHandlers = {
  render: ({session, cwd}, input) =>
    Effect.gen(function* () {
      const files = yield* Files.Files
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
        camera,
        notice: EPIC_NOTICE,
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
        notice: EPIC_NOTICE,
        imageBase64: Buffer.from(sheet.bytes).toString('base64'),
      }
    }),
  export: ({session, cwd}, input) =>
    Effect.gen(function* () {
      const files = yield* Files.Files
      const file =
        input.format === 'project'
          ? {...(yield* session.saveProject), notices: []}
          : yield* session.exportFile(input.format, input.resolution)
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
