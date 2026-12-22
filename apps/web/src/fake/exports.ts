import {
  EPIC_NOTICE,
  FeatureUnavailable,
  type CommandInputDecoded,
  type ExportFormat,
  type GlbSummary,
} from '@exhuman/contracts'

const FORMATS: Readonly<Record<ExportFormat, {readonly name: string; readonly file: string}>> = {
  glb: {name: 'Rigged model (GLB, posed bind)', file: '.glb'},
  game: {name: 'Game model (GLB with LODs, humanoid bones)', file: '-game.glb'},
  obj: {name: 'Surface model (OBJ)', file: '.obj'},
  animation: {name: 'Animation rig (GLB, needs Pose → Rig)', file: '-animation.glb'},
  csv: {name: 'Measurements (CSV)', file: '.csv'},
  maps: {name: 'Material maps (ZIP)', file: '-materials.zip'},
  faceMaps: {name: 'Face maps (ZIP)', file: '-face-maps.zip'},
  assembly: {name: 'Local assembly (ZIP)', file: '-assembly.zip'},
  project: {name: 'Editable project', file: '.exhuman'},
}

const GLB: GlbSummary = {
  version: 2,
  bytes: 16384,
  nodes: 30,
  meshes: 3,
  primitives: 5,
  skins: 2,
  joints: [24, 24],
  materials: 5,
  textures: 9,
  images: 9,
  animations: 0,
  morphTargets: 0,
  binBytes: 12288,
  meshNames: ['Body', 'Cotton tee', 'Track shorts'],
}

export const exportCatalog = Object.entries(FORMATS).map(([id, {name}]) => ({id, name}))

export const exportFile = (session: string, input: CommandInputDecoded<'export'>) => {
  if (input.format === 'animation') {
    throw new FeatureUnavailable({
      feature: 'export animation',
      reason: "Animation export needs a character rig, which is built in the editor's Pose → Rig step.",
      hint: 'Use export glb for a rigged model in the current pose.',
    })
  }
  return {
    path: input.out ?? `~/.exhuman/exports/${session}/${session}${FORMATS[input.format].file}`,
    format: input.format,
    bytes: 4096 * Math.max(1, (input.resolution ?? 2048) / 512),
    notices:
      input.format === 'csv'
        ? []
        : [EPIC_NOTICE, ...(input.format === 'glb' ? ['Included Cotton tee, Track shorts.'] : [])],
    ...(input.format === 'glb' ? {glb: GLB} : {}),
  }
}
