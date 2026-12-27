import * as Schema from 'effect/Schema'
import {defineCommand} from '../command.ts'
import {OutlineBand} from '../outline.ts'
import {Camera, Crop, FilePath, HexColor, NAMED_VIEW_NAMES, ViewAngle, Viewpoint, withDefault} from '../primitives.ts'

export const EPIC_NOTICE = [
  'Character exports and renders include meshes, rig data, textures or hair from Epic Games (Unreal Engine EULA,',
  'https://www.unrealengine.com/eula/unrealengine). Retain the notices and review the publisher terms before sharing.',
  'Unreal® Engine, Copyright 1998 - 2026, Epic Games, Inc. All rights reserved.',
].join(' ')

/** What each render answers with. `exh describe render` and every export carry the full notice. */
export const EPIC_NOTICE_SHORT =
  'Contains Epic Games content (Unreal Engine EULA). Before sharing, read the full notice: exh describe render.'

export const EXPORT_FORMATS = [
  'glb',
  'game',
  'obj',
  'animation',
  'csv',
  'maps',
  'faceMaps',
  'assembly',
  'project',
] as const
export const ExportFormat = Schema.Literals(EXPORT_FORMATS)
export type ExportFormat = typeof ExportFormat.Type

export const TEXTURE_RESOLUTIONS = [512, 1024, 2048, 4096] as const
export const TextureResolution = Schema.Int.check(
  Schema.makeFilter((value: number) => TEXTURE_RESOLUTIONS.some(allowed => allowed === value), {
    message: 'Use 512, 1024, 2048 or 4096',
    toJsonSchema: () => ({}),
  }),
)

const Fraction = Schema.Finite.check(Schema.isBetween({minimum: 0, maximum: 1}))

export const renderViewFields = {
  view: Schema.String.annotate({description: `Named view: ${NAMED_VIEW_NAMES.join(', ')}`}).pipe(withDefault('front')),
  crop: Schema.optionalKey(Crop.annotate({description: 'Override the framing (full, head, eyes, torso, feet, ...)'})),
  angle: Schema.optionalKey(ViewAngle.annotate({description: 'Override the orbit angle of the named view'})),
  camera: Schema.optionalKey(Camera.annotate({description: 'Explicit camera; wins over view/crop'})),
}

const rulers = Schema.Boolean.annotate({
  description: 'Draw a scale in cm and the height of chin, shoulders, chest, waist, hip and knees (level views)',
}).pipe(withDefault(false))

const background = Schema.optionalKey(HexColor.annotate({description: 'Solid background color'}))

export const RenderInput = Schema.Struct({
  ...renderViewFields,
  width: Schema.Int.check(Schema.isBetween({minimum: 64, maximum: 4096})).pipe(withDefault(768)),
  height: Schema.Int.check(Schema.isBetween({minimum: 64, maximum: 4096})).pipe(withDefault(1024)),
  transparent: Schema.Boolean.annotate({
    description: 'Transparent background, floor hidden',
  }).pipe(withDefault(false)),
  background,
  rulers,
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
    'A full-quality frame at the exact pixel size, without guides.',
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
    rulers,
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
    {cli: '--session hero render.sheet --views front,left,back --rulers', note: 'heights and widths in cm'},
    {cli: '--session hero render.sheet --views front,face,back --out sheet.png'},
  ],
})

export const renderCompare = defineCommand({
  name: 'render.compare',
  group: 'output',
  scope: 'session',
  runsIn: 'daemon',
  readOnly: true,
  mcp: true,
  summary: 'Hold the character against a reference picture: side by side, with measured outlines.',
  description: [
    'Writes one PNG: the reference, the render and both outlines (red: only the reference, blue: only the render).',
    "When the reference has a plain or simple background, bands lists the width of both figures from head to foot in % of the figure's height,",
    'with arms, torso and legs apart in parts; overlap says how much of the outlines agree. Fix the band with the least overlap first.',
    '--area picks one figure of a turnaround, or the face, as fractions of the picture: left,top,width,height.',
    'Outlines only compare when both show the same part of the body in a similar pose. Judge faces by eye.',
  ].join('\n'),
  input: Schema.Struct({
    reference: FilePath.annotate({description: 'PNG, JPEG or WebP to compare with'}),
    ...renderViewFields,
    area: Schema.optionalKey(
      Schema.Tuple([Fraction, Fraction, Fraction, Fraction]).annotate({
        description: 'Part of the reference as fractions of its size: left,top,width,height',
      }),
    ),
    height: Schema.Int.check(Schema.isBetween({minimum: 256, maximum: 2048})).pipe(withDefault(900)),
    out: Schema.optionalKey(FilePath),
  }),
  output: Schema.Struct({
    path: Schema.String,
    width: Schema.Int,
    height: Schema.Int,
    view: Schema.String,
    overlap: Schema.NullOr(Schema.Finite).annotate({
      description:
        'Shared area of both outlines, 0..1. Null when the figure cannot be told from its background; note says why',
    }),
    bands: Schema.Array(OutlineBand),
    note: Schema.optionalKey(Schema.String),
    notice: Schema.String,
    bytes: Schema.optionalKey(Schema.Int),
  }),
  positional: ['reference', 'view'],
  notices: [EPIC_NOTICE],
  examples: [
    {cli: '--session hero render.compare concept.png front'},
    {cli: '--session hero render.compare turnaround.png left --area 0.4,0,0.2,1'},
  ],
})

/** Bone names of a game export: Mixamo (`mixamorigHips` or `mixamorig:Hips`), Godot Humanoid or UE5 Mannequin. */
export const GAME_BONE_NAMES = ['mixamo', 'mixamo-colon', 'godot', 'ue5'] as const
export const GameBoneNames = Schema.Literals(GAME_BONE_NAMES)
export type GameBoneNames = typeof GameBoneNames.Type

/** The hair of a game export: cards, drawn in one of three ways, one closed surface, or none. */
export const GAME_HAIR = ['layered', 'mask', 'blend', 'shell', 'none'] as const
export const GameHair = Schema.Literals(GAME_HAIR)
export type GameHair = typeof GameHair.Type

/** The brows and lashes of a game export: blended strips, closed shapes, or none. */
export const GAME_FACE_HAIR = ['cards', 'solid', 'none'] as const
export const GameFaceHair = Schema.Literals(GAME_FACE_HAIR)
export type GameFaceHair = typeof GameFaceHair.Type

/** How a game export stores the textures that need no alpha, or that it has none. */
export const GAME_TEXTURES = ['jpeg', 'png', 'none'] as const
export const GameTextures = Schema.Literals(GAME_TEXTURES)
export type GameTextures = typeof GameTextures.Type

/** Each level is a share of the triangles (up to 1) or a triangle budget (whole numbers above 1). */
export const GameLods = Schema.Array(Schema.Finite.check(Schema.isGreaterThan(0)))
  .check(Schema.isBetweenLength(1, 6))
  .check(
    Schema.makeFilter((lods: ReadonlyArray<number>) => lods.every(lod => lod <= 1 || Number.isInteger(lod)), {
      message: 'Use shares up to 1 (0.5 is half of the triangles) or whole triangle budgets (15000)',
      toJsonSchema: () => ({}),
    }),
    Schema.makeFilter(
      (lods: ReadonlyArray<number>) => {
        // A first level of 1 is the full mesh, whichever way the others are given.
        const rest = lods[0] === 1 ? lods.slice(1) : lods
        return rest.every((lod, i) => (i === 0 ? lod !== 1 : lod < rest[i - 1]!) && lod <= 1 === rest[0]! <= 1)
      },
      {
        message:
          'List the levels from most to least detailed, all as shares or all as triangle budgets (a first level of 1 is full detail in both)',
        toJsonSchema: () => ({}),
      },
    ),
  )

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

export const GameLevelSummary = Schema.Struct({
  level: Count,
  path: Schema.String,
  bytes: Count,
  target: Schema.Finite.annotate({description: 'The `lod` value this level was made for'}),
  deviation: Schema.Finite.annotate({
    description:
      'How far, in metres, the surface may be from the full mesh (hair: four times that). Under 0.002 is hard to see',
  }),
  triangles: Count,
  vertices: Count,
  bones: Count,
  meshes: Count,
  materials: Count,
  textures: Count,
  textureBytes: Count,
})
export type GameLevelSummary = typeof GameLevelSummary.Type

export const GameProblem = Schema.Struct({
  level: Count,
  severity: Schema.Literals(['error', 'warning']),
  code: Schema.String,
  message: Schema.String,
})
export type GameProblem = typeof GameProblem.Type

export const GameSummary = Schema.Struct({
  bones: GameBoneNames,
  units: Schema.Literal('metres'),
  up: Schema.Literal('+Y'),
  forward: Schema.Literal('+Z'),
  height: Schema.Finite.annotate({description: 'Height of the mesh in metres, hair and shoes included'}),
  lift: Schema.Finite.annotate({
    description: 'How far the character was raised, in metres, so that the soles stand at 0',
  }),
  hiddenSkin: Count.annotate({
    description: 'Triangles of skin left out because clothes hide them (0 with fullBody)',
  }),
  expressions: Schema.Array(Schema.String).annotate({description: 'Blendshapes of the face (ARKit names)'}),
  materials: Schema.Array(
    Schema.Struct({
      name: Schema.String,
      alpha: Schema.String.annotate({description: 'OPAQUE, MASK or BLEND'}),
      textures: Schema.Record(Schema.String, Schema.String).annotate({description: 'Slot to pixel size'}),
    }),
  ).annotate({description: 'Materials of the first level; every level uses the same ones'}),
  extensions: Schema.Array(Schema.String).annotate({description: 'glTF extensions an importer may ignore'}),
  lods: Schema.Array(GameLevelSummary),
  valid: Schema.Boolean.annotate({description: 'The written files have no problem of severity error'}),
  problems: Schema.Array(GameProblem),
}).annotate({description: 'What a game export wrote, read back from the files and checked'})
export type GameSummary = typeof GameSummary.Type

export const exportCommand = defineCommand({
  name: 'export',
  group: 'output',
  scope: 'session',
  runsIn: 'daemon',
  readOnly: true,
  mcp: true,
  summary:
    'Export the character: glb (rigged), game (engine-ready GLB with LODs), obj, animation glb, measurements csv, material maps, assembly zip or project.',
  description: [
    'Formats:',
    '  glb        rigged GLB in the current pose as bind pose, with clothing and baked hair (Y-up, metres)',
    '  game       GLB for Godot, Unreal, Unity or Three.js: A-pose, 52 humanoid bones, face blendshapes, fitted outfit;',
    '             --bones picks the bone names, --lod writes one file per level (hero_LOD0.glb, hero_LOD1.glb, ...).',
    '             The soles stand at 0 and skin under clothes is left out (--full-body keeps it).',
    '             --textures none writes no images: colours in the vertices, closed hair, solid brows and lashes.',
    '             --clips adds animation clips, in the first level.',
    '             The files are read back and checked: see `game.valid` and `game.problems`',
    '  obj        surface model',
    '  animation  animated GLB with every joint of the rig (1,185, face included), the outfit and hair; --clips picks the motion (default Idle)',
    '  csv        all body measurements, face distances and the survey report',
    '  maps       material texture ZIP; faceMaps: face texture ZIP',
    '  assembly   ZIP with GLB, project, measurements, preview and Creator records',
    '  project    .exhuman editable project (same as session.save)',
    'The licence notices of what is exported are returned in `notices`.',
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
        description: 'Texture size for glb/game/maps/assembly (default: editor setting, 2048)',
      }),
    ),
    bones: Schema.optionalKey(
      GameBoneNames.annotate({
        description:
          'game: bone names. mixamo (default) writes mixamorigHips, mixamo-colon mixamorig:Hips, godot Hips, ue5 pelvis',
      }),
    ),
    twistBones: Schema.optionalKey(
      Schema.Boolean.annotate({
        description: 'game: keep a twist bone in each upper and lower limb (60 bones), for smoother wrists and hips',
      }),
    ),
    lod: Schema.optionalKey(
      GameLods.annotate({
        description:
          'game: detail levels, one file each, most detailed first. Shares of the triangles (1,0.5,0.25) or triangle budgets (60000,20000)',
      }),
    ),
    expressions: Schema.optionalKey(
      Schema.Boolean.annotate({
        description:
          'game: face blendshapes (default true). false makes smaller files whose face can be simplified too',
      }),
    ),
    fullBody: Schema.optionalKey(
      Schema.Boolean.annotate({
        description:
          'game: keep the skin that clothes hide (default false), for example to take clothes off in the game',
      }),
    ),
    hair: Schema.optionalKey(
      GameHair.annotate({
        description:
          'game: layered (default) draws a cut-out core and soft blended edges over it, mask only the core (cheapest), blend one blended mesh, shell one closed opaque surface for a stylised look, none leaves the hair out',
      }),
    ),
    faceHair: Schema.optionalKey(
      GameFaceHair.annotate({
        description:
          'game: brows and lashes. cards (default) keeps the single hairs, solid makes one closed shape per brow and lid, none leaves them out',
      }),
    ),
    textures: Schema.optionalKey(
      GameTextures.annotate({
        description:
          'game: jpeg (default) for textures without alpha, png for lossless ones in a larger file, none for colours in the vertices and no images at all (hair and faceHair then default to shell and solid)',
      }),
    ),
    clips: Schema.optionalKey(
      Schema.Array(Schema.String)
        .check(Schema.isBetweenLength(1, 16))
        .annotate({description: 'game, animation: clips to add, by id from catalog.list clips'}),
    ),
    clip: Schema.optionalKey(Schema.String.annotate({description: 'One clip, like clips with a single name'})),
  }),
  output: Schema.Struct({
    path: Schema.String,
    format: Schema.String,
    bytes: Schema.Int,
    notices: Schema.Array(Schema.String),
    glb: Schema.optionalKey(GlbSummary),
    game: Schema.optionalKey(GameSummary),
  }),
  positional: ['format'],
  notices: [EPIC_NOTICE],
  examples: [
    {cli: '--session hero export glb --out hero.glb'},
    {
      cli: '--session hero export game --bones godot --lod 1,0.5,0.25 --resolution 1024 --out hero.glb',
      input: {format: 'game', bones: 'godot', lod: [1, 0.5, 0.25], resolution: 1024, out: 'hero.glb'},
      note: 'Writes hero_LOD0.glb, hero_LOD1.glb and hero_LOD2.glb',
    },
    {
      cli: '--session hero export game --clips Idle,wave --out hero.glb',
      input: {format: 'game', clips: ['Idle', 'wave'], out: 'hero.glb'},
    },
    {cli: '--session hero export animation --clip wave --out wave.glb'},
    {cli: '--session hero export csv'},
  ],
})

export const outputCommands = [render, renderSheet, renderCompare, exportCommand] as const
