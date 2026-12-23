import {isCharacterFile, writeCharacterFile, writeRecords} from '../epic/package-writer.ts'
import {epicExportNotice, lipDetailNotice} from './export-notice.ts'
import {confirmExport} from '../epic/export-terms.ts'
import {confirmHairExport, includeHairNotice} from '../hair-studio/export-terms.ts'
import {isRigged} from '../rig/schema.ts'
import {slug} from './text.ts'
import {assemblyProjectFiles} from './storage.ts'
import {zipSync, strToU8} from 'fflate'
import {capture} from './photo.ts'
import {surveyReport} from '../survey/index.ts'
import type {EpicFrame} from '../types/frame.ts'
import type {ExportedAsset, GameAsset, GameAssetOptions} from '../types/export.ts'
import type {ExportHost, MeasureHost, StudioWithAsset, WardrobeReport, WardrobeReportItem} from '../types/app.ts'
const quote = (v: unknown) => '"' + String(v ?? '').replaceAll('"', '""') + '"'
function wardrobeNote({mode, included, omitted}: WardrobeReport): string {
  const names = (items: WardrobeReportItem[]) =>
    items
      .map(({name, type, inactiveMarks: n}) => {
        const label = (name || type).replace(/[\r\n]/g, ' ')
        return n ? label + ' (' + n + ' inactive damage ' + (n === 1 ? 'mark' : 'marks') + ')' : label
      })
      .join(', ')
  const lines: string[] = []
  if (included.length) lines.push('Included ' + names(included) + '.')
  if (omitted.length)
    lines.push(
      'Omitted ' +
        names(omitted) +
        '. ' +
        (mode === 'multi'
          ? 'Multi-weight rigs omit cloth.'
          : mode === 'neutral'
            ? 'Neutral rigs support jewelry and fitted stockings.'
            : 'No visible mesh.'),
    )
  return lines.join(' ')
}
export function measurements(ctx: Pick<ExportHost, 'body' | 's' | 'model' | 'bounds'>): string {
  const {body: b, s, model: m, bounds} = ctx as unknown as MeasureHost
  const rows: unknown[][] = [
    [
      'Group',
      'Measurement',
      'Unit',
      'Target',
      'Fitted',
      'With sculpt',
      'Minimum target',
      'Maximum target',
      'Read only',
    ],
  ]
  for (const c of b.controls) {
    const {id} = c
    rows.push([
      c.group,
      c.label,
      c.metric ? 'cm' : '',
      s.targets[id],
      (m.creatorValues || m.values)[id],
      m.values[id],
      bounds[id]?.min ?? c.min,
      bounds[id]?.max ?? c.max,
      !!c.diagnostic,
    ])
  }
  if (b.head) for (const g of b.head.measure(m)) rows.push(['Face', g.label, 'mm', '', g.value, g.value, '', '', true])
  if (s.engine === 'epic')
    for (const r of surveyReport(b, m))
      rows.push(['Survey · ' + r.status, r.label, r.unit, '', '', r.value ?? '', '', '', true])
  return rows.map(r => r.map(quote).join(',')).join('\r\n') + '\r\n'
}
const asset = (data: ExportedAsset['data'], name: string, type: string): ExportedAsset => ({data, name, type})

/** Build one export as a file. Returns false when the user declined the publisher's terms. */
export async function buildAsset(
  ctx: ExportHost,
  kind: string,
  clips?: readonly string[],
): Promise<ExportedAsset | false> {
  if (!isCharacterFile(kind) && !['glb', 'obj', 'assembly', 'animation', 'csv', 'maps', 'faceMaps'].includes(kind))
    throw Error('Unsupported export format.')
  return holdStill(ctx, kind, () => exportStill(ctx, kind, clips))
}

/** Build a game export: one GLB per level of detail. Returns false when the user declined the publisher's terms. */
export async function buildGame(ctx: ExportHost, options: GameAssetOptions): Promise<GameAsset | false> {
  return holdStill(ctx, 'game', async () => {
    const {exportGame} = await import('../rig/local.ts')
    const name = slug(ctx.s.name)
    let worn: WardrobeReport | undefined
    const levels = await exportGame(ctx, name, {...options, onGarments: report => (worn = report)})
    if (worn && (worn.included.length || worn.omitted.length))
      ctx.notify(wardrobeNote(worn) + ' Fitted to the A-pose. Live cloth and skin response stay in the editor.')
    return {
      name: name + '-game',
      triangles: levels[0].trianglesBefore,
      levels: levels.map(({target, error, bytes}) => ({target, error, data: bytes})),
    }
  })
}

/** Ask for the publisher's terms, then run an export with the eyes, motion and teeth at rest. */
async function holdStill<A>(ctx: ExportHost, kind: string, build: () => Promise<A>): Promise<A | false> {
  if (ctx.s.engine === 'epic' && kind !== 'csv' && !(await confirmExport())) return false
  const studio = ctx.stage?.figure?.studio as StudioWithAsset | null | undefined
  if (
    (kind === 'assembly' || (studio?.root.visible && ['glb', 'game', 'obj', 'animation'].includes(kind))) &&
    !(await confirmHairExport(ctx.s.look.groom, studio?.asset, studio?.assetId))
  )
    return false
  const run = () => (ctx.eyes ? ctx.eyes.still(build) : build())
  const inspecting = (ctx.model as EpicFrame | undefined)?.head?.inspectTeeth || ctx.drawnDentalPose
  try {
    if (inspecting) {
      ctx.suspendDental = true
      ctx.draw()
    }
    return await (ctx.motion ? ctx.motion.still(run) : run())
  } finally {
    if (inspecting) {
      ctx.suspendDental = false
      ctx.draw()
      ctx.repaint()
    }
  }
}
async function exportStill(ctx: ExportHost, kind: string, clips?: readonly string[]): Promise<ExportedAsset> {
  const {s} = ctx
  const name = slug(s.name)
  const clothing = s.look.clothing !== false && s.wardrobe?.items.some(item => item.visible !== false)
  let posed: WardrobeReport | undefined, animation: WardrobeReport | undefined
  const posedOptions = {
    state: s,
    onGarments: (report: WardrobeReport) => {
      posed = report
    },
  }
  const animationReport = (report: WardrobeReport) => {
    animation = report
  }
  if (kind === 'animation') {
    const {exportAnimation} = await import('../rig/local.ts')
    const bytes = await exportAnimation(ctx, name, animationReport, clips ?? ['Idle'])
    if (clothing)
      ctx.notify(
        wardrobeNote(animation!) +
          (animation!.included.length ? ' Live cloth and skin response stay in the editor.' : ''),
      )
    return asset(bytes, name + '-animation.glb', 'model/gltf-binary')
  }
  if (isCharacterFile(kind)) {
    const file = await writeCharacterFile(ctx, kind)
    if (!file.bytes) throw Error('The character file writer returned no data for ' + kind + '.')
    return asset(file.bytes, name + file.suffix, file.type ?? 'application/octet-stream')
  }
  if (kind === 'csv') return asset(measurements(ctx), name + '.csv', 'text/csv')
  if (kind === 'maps' || kind === 'faceMaps') {
    const {textureBundle} = await import('../studio/material-export.ts')
    const zip = await textureBundle(ctx.stage, ctx.resolution || 2048, {
      faceOnly: kind === 'faceMaps',
      progress: (label: string) => (ctx.dom.busy.textContent = label),
    })
    return asset(zip, name + (kind === 'faceMaps' ? '-face-maps' : '-materials') + '.zip', 'application/zip')
  }
  const {glb, obj} = await import('../studio/rig-export.ts')
  const {withBakedHair} = await import('../hair-studio/bake.ts')
  return withBakedHair(ctx, async () => {
    if (kind === 'obj') return asset(await obj(ctx.stage, name), name + '.obj', 'text/plain')
    if (kind === 'assembly') {
      const state = ctx.snapshot(true)
      const files: Record<string, Uint8Array> = {
        ...(await assemblyProjectFiles(state)),
        'measurements.csv': strToU8(measurements(ctx)),
        'preview.png': new Uint8Array(await (await capture(ctx)).arrayBuffer()),
        'character.glb': await glb(ctx.stage, name, ctx.resolution, null, posedOptions),
      }
      includeHairNotice(
        files,
        state.look?.groom,
        ctx.stage.figure.studio?.asset,
        (ctx.stage.figure.studio as StudioWithAsset | null | undefined)?.assetId,
      )
      if (isRigged(s)) {
        const {exportAnimation} = await import('../rig/local.ts')
        files['animation.glb'] = await exportAnimation(ctx, name, animationReport)
        if (s.rig.options?.multi) {
          const {default: adapter} = await import('../../shipped/influences.js?raw')
          files['three/influences.js'] = strToU8(adapter)
        }
      }
      files['README.txt'] = strToU8(
        [
          s.name,
          '',
          files['project.json']
            ? 'Open this ZIP in exhuman to edit the shape. Rebuild the animation rig in Pose if needed.'
            : 'Keep the original project to edit this imported identity. Its source files are excluded from this assembly.',
          'character.glb is a Y-up rig in metres. The visible pose is its bind pose.',
          'It has four influences per vertex and a texture atlas. Pose corrections are baked at the current pose.',
          ...(clothing
            ? [
                'character.glb wardrobe · ' + wardrobeNote(posed!),
                'Posed garments use the committed drape, approximate skin weights and standard materials.',
                'Stocking maps carry committed damage. Live tears, fabric highlights, cloth motion and skin response stay in the editor.',
              ]
            : []),
          ...(isRigged(s)
            ? [
                'animation.glb uses a neutral bind and 1,185 joints. Use expression shapes separately from joint animation.',
                ...(clothing ? ['animation.glb wardrobe · ' + wardrobeNote(animation!)] : []),
                ...(animation?.included.length
                  ? ['Fitted stockings share the body skeleton. Extreme poses may need corrective shapes.']
                  : []),
                s.rig.options?.multi
                  ? 'Multi-weight GLB. Call enableFullSkin(gltf.scene) from three/influences.js after loading in Three.js.'
                  : 'The portable GLB fits four influences per vertex.',
              ]
            : []),
          'state/ contains the two Creator records. Import them independently to transfer the body or face.',
          'The preview image shows the studio camera at export time.',
          ...epicExportNotice,
          ...lipDetailNotice,
        ].join('\n'),
      )
      const records = await writeRecords(ctx)
      files['state/' + name + '.body'] = records.body!
      files['state/' + name + '.face'] = records.face!
      if (!files['project.json'])
        ctx.notify('Assembly exported. Save the editable project separately to keep imported sources.')
      return asset(zipSync(files, {level: 0}), name + '-assembly.zip', 'application/zip')
    }
    const bytes = await glb(ctx.stage, name, ctx.resolution, null, posedOptions)
    if (clothing) ctx.notify(wardrobeNote(posed!) + ' Posed bind. Live cloth and skin response stay in the editor.')
    return asset(bytes, name + '.glb', 'model/gltf-binary')
  })
}
