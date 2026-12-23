import type {NightSurfaceDesign, NightSurfaceProfile} from '../types/night-dresses.ts'
// Width of an observed repeat (metres), relief, roughness variance,
// micro-cavity contrast. These are grain samples, independent of the print.
const swatches = {
  wool: [0.058, 0.27, 0.19, 0.56],
  denim: [0.033, 0.43, 0.24, 0.8],
  canvas: [0.017, 0.54, 0.26, 0.93],
  flannel: [0.023, 0.3, 0.17, 0.57],
  woven: [0.022, 0.35, 0.2, 0.63],
  fleece: [0.036, 0.31, 0.15, 0.45],
  jersey: [0.024, 0.34, 0.19, 0.54],
  crepe: [0.019, 0.32, 0.21, 0.38],
  leather: [0.071, 0.31, 0.27, 0.35],
}
export function surfaceProfile(
  type: string,
  region: string,
  design?: NightSurfaceDesign,
): NightSurfaceProfile | undefined {
  const panel = design?.regions[region]
  if (!panel || (panel.material?.metalness ?? 0) > 0.2 || type === 'glasses') return
  let name: string | undefined
  if (type === 'highTops' || type === 'canvasLow') {
    if (['canvas', 'tongue', 'piping', 'whole'].includes(region)) name = 'canvas'
    else if (region === 'laces') name = 'woven'
  } else if (panel.fabric === 'leather') {
    if (!['rubber', 'thread'].includes(region)) name = 'leather'
  } else if (type === 'checkShirt') name = 'flannel'
  else if (type === 'slipDress' && panel.fabric === 'jersey') name = 'crepe'
  else if (type === 'hoodie' && panel.fabric === 'jersey' && region !== 'cord') name = 'fleece'
  else if (Object.hasOwn(swatches, panel.fabric)) name = panel.fabric
  if (name) return {name, fabric: panel.fabric, params: swatches[name as keyof typeof swatches]}
}
