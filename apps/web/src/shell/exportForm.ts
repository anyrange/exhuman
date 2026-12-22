import type {CommandInput, ExportFormat, GlbSummary} from '@exhuman/contracts'
import type {ClientError} from '~/rpc/errors'

const TEXTURED: ReadonlySet<ExportFormat> = new Set(['glb', 'game', 'maps', 'faceMaps', 'assembly'])

export const isTextured = (format: ExportFormat) => TEXTURED.has(format)

export const exportInput = ({
  format,
  resolution,
  out,
}: {
  readonly format: ExportFormat
  readonly resolution: number
  readonly out: string
}): CommandInput<'export'> => ({
  format,
  ...(isTextured(format) ? {resolution} : {}),
  ...(out.trim() !== '' ? {out: out.trim()} : {}),
})

export const hasRig = (keys: unknown) => Array.isArray(keys) && keys.includes('rig')

export const saysUnavailable = (error: ClientError) => error._tag === 'FeatureUnavailable'

const count = (amount: number, noun: string) => `${amount} ${noun}${amount === 1 ? '' : 's'}`

export const glbLine = (glb: GlbSummary | undefined) =>
  glb === undefined
    ? undefined
    : [
        glb.meshes === 1 ? '1 mesh' : `${glb.meshes} meshes`,
        count(glb.skins, 'skin'),
        count(glb.joints[0] ?? 0, 'joint'),
        count(glb.materials, 'material'),
      ].join(', ')
