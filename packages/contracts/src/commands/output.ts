import * as Schema from 'effect/Schema'
import {defineCommand} from '../command.ts'
import {Camera, Crop, FilePath, HexColor, NAMED_VIEW_NAMES, ViewAngle, Viewpoint, withDefault} from '../primitives.ts'

export const EPIC_NOTICE = [
  'Character exports and renders include meshes, rig data, textures or hair from Epic Games (Unreal Engine EULA,',
  'https://www.unrealengine.com/eula/unrealengine). Retain the notices and review the publisher terms before sharing.',
  'Unreal® Engine, Copyright 1998 - 2026, Epic Games, Inc. All rights reserved.',
].join(' ')

export const EXPORT_FORMATS = ['glb', 'obj', 'animation', 'csv', 'maps', 'faceMaps', 'assembly', 'project'] as const
export const ExportFormat = Schema.Literals(EXPORT_FORMATS)
export type ExportFormat = typeof ExportFormat.Type

export const TEXTURE_RESOLUTIONS = [512, 1024, 2048, 4096] as const
export const TextureResolution = Schema.Int.check(
  Schema.makeFilter((value: number) => TEXTURE_RESOLUTIONS.some(allowed => allowed === value), {
    message: 'Use 512, 1024, 2048 or 4096',
    toJsonSchema: () => ({}),
  }),
)

export const renderViewFields = {
  view: Schema.String.annotate({description: `Named view: ${NAMED_VIEW_NAMES.join(', ')}`}).pipe(withDefault('front')),
  crop: Schema.optionalKey(Crop.annotate({description: 'Override the framing (full, head, eyes, torso, feet, ...)'})),
  angle: Schema.optionalKey(ViewAngle.annotate({description: 'Override the orbit angle of the named view'})),
  camera: Schema.optionalKey(Camera.annotate({description: 'Explicit camera; wins over view/crop'})),
}

const background = Schema.optionalKey(HexColor.annotate({description: 'Solid background color'}))

export const RenderInput = Schema.Struct({
  ...renderViewFields,
  width: Schema.Int.check(Schema.isBetween({minimum: 64, maximum: 4096})).pipe(withDefault(768)),
  height: Schema.Int.check(Schema.isBetween({minimum: 64, maximum: 4096})).pipe(withDefault(1024)),
  transparent: Schema.Boolean.annotate({
    description: 'Transparent background, floor hidden',
  }).pipe(withDefault(false)),
  background,
  out: Schema.optionalKey(
    FilePath.annotate({
      description: 'PNG path (default ~/.exhuman/renders/<session>/<time>-<view>.png)',
    }),
  ),
})

export const render = defineCommand({
  name: 'render',
  group: 'output',
  scope: 'session',
  runsIn: 'daemon',
  readOnly: true,
  mcp: true,
  summary: 'Render the character to a PNG (named view or explicit camera, any size). Look at it to check your edits.',
  description: [
    "Uses the editor's own still-capture path (full-quality frame, no UI, gizmos or guides) at the exact pixel size.",
    `Named views: ${NAMED_VIEW_NAMES.join(', ')}. "face" frames the head from the front.`,
    'Returns the file path; over MCP the image itself is attached.',
  ].join('\n'),
  input: RenderInput,
  output: Schema.Struct({
    path: Schema.String,
    width: Schema.Int,
    height: Schema.Int,
    view: Schema.String,
    bytes: Schema.Int,
    notice: Schema.String,
    camera: Schema.optionalKey(Viewpoint),
  }),
  positional: ['view'],
  notices: [EPIC_NOTICE],
  examples: [
    {cli: '--session hero render front', input: {view: 'front'}},
    {cli: '--session hero render face --width 768 --height 768 --out face.png'},
    {cli: `--session hero render --camera '{"position":[0,1.6,0.6],"target":[0,1.55,0]}'`},
  ],
})

export const renderSheet = defineCommand({
  name: 'render.sheet',
  group: 'output',
  scope: 'session',
  runsIn: 'daemon',
  readOnly: true,
  mcp: true,
  summary: 'Render several views into one labelled contact sheet PNG — the cheapest way to see the whole character.',
  input: Schema.Struct({
    views: Schema.Array(Schema.String)
      .check(Schema.isBetweenLength(1, 16))
      .annotate({description: 'Named views, in order'})
      .pipe(withDefault(['front', 'three-quarter', 'left', 'back', 'face'])),
    tileWidth: Schema.Int.check(Schema.isBetween({minimum: 64, maximum: 2048})).pipe(withDefault(384)),
    tileHeight: Schema.Int.check(Schema.isBetween({minimum: 64, maximum: 2048})).pipe(withDefault(512)),
    columns: Schema.optionalKey(
      Schema.Int.check(Schema.isBetween({minimum: 1, maximum: 8})).annotate({
        description: 'Default: all views in one row up to 5',
      }),
    ),
    transparent: Schema.Boolean.pipe(withDefault(false)),
    background: Schema.optionalKey(HexColor),
    out: Schema.optionalKey(FilePath),
  }),
  output: Schema.Struct({
    path: Schema.String,
    width: Schema.Int,
    height: Schema.Int,
    views: Schema.Array(Schema.String),
    notice: Schema.String,
    bytes: Schema.optionalKey(Schema.Int),
  }),
  notices: [EPIC_NOTICE],
  examples: [
    {cli: '--session hero render.sheet'},
    {cli: '--session hero render.sheet --views front,face,back --out sheet.png'},
  ],
})

const Count = Schema.Int

export const GlbSummary = Schema.Struct({
  version: Count,
  bytes: Count,
  generator: Schema.optionalKey(Schema.String),
  nodes: Count,
  meshes: Count,
  primitives: Count,
  skins: Count,
  joints: Schema.Array(Count).annotate({description: 'Joints of each skin'}),
  materials: Count,
  textures: Count,
  images: Count,
  animations: Count,
  morphTargets: Count,
  binBytes: Count,
  meshNames: Schema.Array(Schema.String).annotate({description: 'The first 40'}),
}).annotate({description: 'Structure of GLB exports: meshes, skins, joint counts, materials, animations'})
export type GlbSummary = typeof GlbSummary.Type

export const exportCommand = defineCommand({
  name: 'export',
  group: 'output',
  scope: 'session',
  runsIn: 'daemon',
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
  input: Schema.Struct({
    format: ExportFormat,
    out: Schema.optionalKey(
      FilePath.annotate({
        description: 'Destination (default ~/.exhuman/exports/<session>/<name>.<ext>)',
      }),
    ),
    resolution: Schema.optionalKey(
      TextureResolution.annotate({
        description: 'Texture size for glb/maps/assembly (default: editor setting, 2048)',
      }),
    ),
  }),
  output: Schema.Struct({
    path: Schema.String,
    format: Schema.String,
    bytes: Schema.Int,
    notices: Schema.Array(Schema.String),
    glb: Schema.optionalKey(GlbSummary),
  }),
  positional: ['format'],
  notices: [EPIC_NOTICE],
  examples: [{cli: '--session hero export glb --out hero.glb'}, {cli: '--session hero export csv'}],
})

export const outputCommands = [render, renderSheet, exportCommand] as const
