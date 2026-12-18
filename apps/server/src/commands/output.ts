// Renders and exports: files on disk, plus the bytes for MCP image content.
import {writeFile} from 'node:fs/promises'
import {z} from 'zod'
import {ExhError} from '../errors.ts'
import {command, filePath, hexColor} from '../spec.ts'

export const EPIC_NOTICE = [
  'Character exports and renders include meshes, rig data, textures or hair from Epic Games (Unreal Engine EULA,',
  'https://www.unrealengine.com/eula/unrealengine). Retain the notices and review the publisher terms before sharing.',
  'Unreal® Engine, Copyright 1998 - 2026, Epic Games, Inc. All rights reserved.',
].join(' ')

const VIEWS = ['front', 'back', 'left', 'right', 'threeQuarter', 'top', 'bottom'] as const
const CROPS = ['full', 'far', 'head', 'eyes', 'mouth', 'torso', 'hips', 'handPair', 'hands', 'legs', 'feet'] as const
// The same table as NAMED_VIEWS in @exhuman/contracts (a test keeps them equal); importing the
// contracts here would double the CLI's start-up time.
export const NAMED: Record<string, {view: string; crop: string}> = {
  front: {view: 'front', crop: 'full'},
  back: {view: 'back', crop: 'full'},
  left: {view: 'left', crop: 'full'},
  right: {view: 'right', crop: 'full'},
  'three-quarter': {view: 'threeQuarter', crop: 'full'},
  threeQuarter: {view: 'threeQuarter', crop: 'full'},
  face: {view: 'front', crop: 'head'},
  'face-three-quarter': {view: 'threeQuarter', crop: 'head'},
  'face-left': {view: 'left', crop: 'head'},
  'face-right': {view: 'right', crop: 'head'},
  'face-back': {view: 'back', crop: 'head'},
  eyes: {view: 'front', crop: 'eyes'},
  hands: {view: 'front', crop: 'handPair'},
  feet: {view: 'threeQuarter', crop: 'feet'},
  torso: {view: 'front', crop: 'torso'},
  top: {view: 'top', crop: 'full'},
}
export const NAMED_VIEWS = Object.keys(NAMED)

const camera = z.object({
  position: z.array(z.number()).length(3).describe('Camera position [x,y,z] in metres (Y up, character faces +Z)'),
  target: z.array(z.number()).length(3).describe('Look-at point [x,y,z]'),
  up: z.array(z.number()).length(3).optional(),
})

const renderInput = z.object({
  view: z
    .string()
    .default('front')
    .describe(`Named view: ${NAMED_VIEWS.join(', ')}`),
  crop: z.enum(CROPS).optional().describe('Override the framing (full, head, eyes, torso, feet, ...)'),
  angle: z.enum(VIEWS).optional().describe('Override the orbit angle of the named view'),
  camera: camera.optional().describe('Explicit camera; wins over view/crop'),
  width: z.number().int().min(64).max(4096).default(768),
  height: z.number().int().min(64).max(4096).default(1024),
  transparent: z.boolean().default(false).describe('Transparent background, floor hidden'),
  background: hexColor.optional().describe('Solid background color'),
  out: filePath.optional().describe('PNG path (default ~/.exhuman/renders/<session>/<time>-<view>.png)'),
})

function stamp() {
  return new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, '').replace('T', '-')
}

/**
 * Input of the daemon's preview-frame route (POST /v1/sessions/:name/frame):
 * the render options without a file, plus an image format. Not a command —
 * frames are not journaled, written to disk or announced as `render` events.
 */
export const frameInput = renderInput.omit({out: true, transparent: true}).extend({
  width: z.number().int().min(64).max(2560).default(512),
  height: z.number().int().min(64).max(2560).default(683),
  format: z.enum(['jpeg', 'webp', 'png']).default('jpeg'),
  quality: z.number().min(0.3).max(1).default(0.82),
})

export type FrameInput = z.infer<typeof frameInput>

export const FRAME_MIME = {jpeg: 'image/jpeg', webp: 'image/webp', png: 'image/png'} as const

export async function renderFrame(env: any, input: FrameInput) {
  return renderOne(
    env,
    {...input, transparent: false, out: undefined},
    {
      format: input.format,
      quality: input.quality,
      settle: false,
    },
  )
}

async function renderOne(
  env: any,
  input: z.infer<typeof renderInput>,
  encode: {format?: string; quality?: number; settle?: boolean} = {},
) {
  const named = NAMED[input.view]
  if (!named && !input.camera)
    throw new ExhError(
      'invalid_input',
      `Unknown view "${input.view}".`,
      `Use one of: ${NAMED_VIEWS.join(', ')}, or pass --camera.`,
    )
  const view = input.angle ?? named?.view ?? 'front'
  const crop = input.crop ?? named?.crop ?? 'full'
  await env.session.setViewport(input.width, input.height)
  return env.page(
    async (h: any, o: any) => ({
      ...(await h.render(o)),
      // Only an unsettled frame can say true: the hair is still changing, so a later frame differs.
      settling: !!h.ctx.stage?.figure?.studio?.settling,
    }),
    {
      view,
      crop,
      camera: input.camera,
      width: input.width,
      height: input.height,
      transparent: input.transparent,
      background: input.background,
      ...encode,
    },
  ) as Promise<{width: number; height: number; base64: string; camera: unknown; settling: boolean}>
}

export const outputCommands = [
  command({
    name: 'render',
    group: 'output',
    scope: 'session',
    readOnly: true,
    mcp: true,
    summary: 'Render the character to a PNG (named view or explicit camera, any size). Look at it to check your edits.',
    description: [
      "Uses the editor's own still-capture path (full-quality frame, no UI, gizmos or guides) at the exact pixel size.",
      `Named views: ${NAMED_VIEWS.join(', ')}. "face" frames the head from the front.`,
      'Returns the file path; over MCP the image itself is attached.',
    ].join('\n'),
    input: renderInput,
    output: z.object({
      path: z.string(),
      width: z.number(),
      height: z.number(),
      view: z.string(),
      bytes: z.number(),
      notice: z.string(),
    }),
    positional: ['view'],
    notices: [EPIC_NOTICE],
    examples: [
      {cli: '--session hero render front', input: {view: 'front'}},
      {cli: '--session hero render face --width 768 --height 768 --out face.png'},
      {cli: '--session hero render --camera \'{"position":[0,1.6,0.6],"target":[0,1.55,0]}\''},
    ],
    async run(env, input) {
      const image = await renderOne(env, input)
      const bytes = Buffer.from(image.base64, 'base64')
      const path = await env.services.outputPath(
        'renders',
        env.session.name,
        input.out,
        env.cwd,
        `${stamp()}-${input.view}.png`,
      )
      await writeFile(path, bytes)
      env.session.emit('render', {path, view: input.view})
      return {
        path,
        width: image.width,
        height: image.height,
        view: input.view,
        bytes: bytes.length,
        camera: image.camera,
        notice: EPIC_NOTICE,
        imageBase64: image.base64,
      }
    },
  }),
  command({
    name: 'render.sheet',
    group: 'output',
    scope: 'session',
    readOnly: true,
    mcp: true,
    summary: 'Render several views into one labelled contact sheet PNG — the cheapest way to see the whole character.',
    input: z.object({
      views: z
        .array(z.string())
        .min(1)
        .max(16)
        .default(['front', 'three-quarter', 'left', 'back', 'face'])
        .describe('Named views, in order'),
      tileWidth: z.number().int().min(64).max(2048).default(384),
      tileHeight: z.number().int().min(64).max(2048).default(512),
      columns: z.number().int().min(1).max(8).optional().describe('Default: all views in one row up to 5'),
      transparent: z.boolean().default(false),
      background: hexColor.optional(),
      out: filePath.optional(),
    }),
    output: z.object({
      path: z.string(),
      width: z.number(),
      height: z.number(),
      views: z.array(z.string()),
      notice: z.string(),
    }),
    notices: [EPIC_NOTICE],
    examples: [
      {cli: '--session hero render.sheet'},
      {cli: '--session hero render.sheet --views front,face,back --out sheet.png'},
    ],
    async run(env, input) {
      const tiles = []
      for (const view of input.views) {
        const image = await renderOne(env, {
          view,
          width: input.tileWidth,
          height: input.tileHeight,
          transparent: input.transparent,
          background: input.background,
        } as any)
        tiles.push({label: view, base64: image.base64})
      }
      const columns = input.columns ?? Math.min(5, tiles.length)
      const sheet = (await env.page((h: any, o: any) => h.sheet(o.tiles, o), {
        tiles,
        columns,
        tileWidth: input.tileWidth,
        tileHeight: input.tileHeight,
      })) as {width: number; height: number; base64: string}
      const bytes = Buffer.from(sheet.base64, 'base64')
      const path = await env.services.outputPath(
        'renders',
        env.session.name,
        input.out,
        env.cwd,
        `${stamp()}-sheet.png`,
      )
      await writeFile(path, bytes)
      env.session.emit('render', {path, view: 'sheet'})
      return {
        path,
        width: sheet.width,
        height: sheet.height,
        views: input.views,
        bytes: bytes.length,
        notice: EPIC_NOTICE,
        imageBase64: sheet.base64,
      }
    },
  }),
  command({
    name: 'export',
    group: 'output',
    scope: 'session',
    readOnly: true,
    mcp: true,
    summary:
      'Export the character: glb (rigged), obj, animation glb, measurements csv, material maps, assembly zip or project.',
    description: [
      "Formats (same code as the editor's Export menu):",
      '  glb        rigged GLB in the current pose as bind pose, with clothing and baked hair (Y-up, metres)',
      '  obj        surface model',
      '  animation  animation GLB (requires a rig built in Pose → Rig; otherwise reports unavailable)',
      '  csv        all body measurements, face distances and the survey report',
      '  maps       material texture ZIP; faceMaps: face texture ZIP',
      '  assembly   ZIP with GLB, project, measurements, preview and Creator records',
      '  project    .exhuman editable project (same as session.save)',
      'The upstream confirmation dialogs are bypassed; their licence notices are returned in `notices`.',
    ].join('\n'),
    input: z.object({
      format: z.enum(['glb', 'obj', 'animation', 'csv', 'maps', 'faceMaps', 'assembly', 'project']),
      out: filePath.optional().describe('Destination (default ~/.exhuman/exports/<session>/<name>.<ext>)'),
      resolution: z
        .number()
        .int()
        .refine(v => [512, 1024, 2048, 4096].includes(v), 'Use 512, 1024, 2048 or 4096')
        .optional()
        .describe('Texture size for glb/maps/assembly (default: editor setting, 2048)'),
    }),
    output: z.object({
      path: z.string(),
      format: z.string(),
      bytes: z.number(),
      notices: z.array(z.string()),
      glb: z.any().optional().describe('Structure of GLB exports: meshes, skins, joint counts, materials, animations'),
    }),
    positional: ['format'],
    notices: [EPIC_NOTICE],
    examples: [{cli: '--session hero export glb --out hero.glb'}, {cli: '--session hero export csv'}],
    async run(env, input) {
      let name: string,
        base64: string,
        notices: string[] = []
      if (input.format === 'project') {
        const project = (await env.page((h: any) => h.saveProject())) as {name: string; base64: string}
        name = (project.name || 'character').replace(/[^\w.-]+/g, '-').toLowerCase() + '.exhuman'
        base64 = project.base64
      } else {
        if (input.format === 'animation') {
          const rigged = await env.page((h: any) => !!h.ctx.s.rig)
          if (!rigged)
            throw new ExhError(
              'unavailable',
              "Animation export needs a character rig, which is built in the editor's Pose → Rig step.",
              'Use export glb for a rigged model in the current pose.',
            )
        }
        const file = (await env.page(
          (h: any, o: any) => h.exportFile(o.format === 'glb' ? 'glb' : o.format, {resolution: o.resolution}),
          input,
        )) as {name: string; base64: string; notices: string[]}
        name = file.name
        base64 = file.base64
        notices = file.notices ?? []
      }
      const bytes = Buffer.from(base64, 'base64')
      const path = await env.services.outputPath('exports', env.session.name, input.out, env.cwd, name)
      await writeFile(path, bytes)
      env.session.emit('export', {path, format: input.format})
      const result: Record<string, unknown> = {
        path,
        format: input.format,
        bytes: bytes.length,
        notices: input.format === 'csv' ? notices : [EPIC_NOTICE, ...notices],
      }
      if (name.endsWith('.glb')) {
        const {inspectGlb} = await import('../glb.ts')
        const {meshNames, ...glb} = inspectGlb(bytes)
        result.glb = {...glb, meshNames: meshNames.slice(0, 40)}
      }
      return result as any
    },
  }),
]
