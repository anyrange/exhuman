import type {MeshStandardMaterial} from 'three'
import type {ChokerFit, NightBody, NightBuilder, NightFrame, NightItem} from '../../types/night-outerwear.ts'
import type {ShaderCompile} from '../../types/night-tops.ts'
import {neckline, cord, sweep, tau} from './choker-fit.ts'

export const clearance = 0.0004
const velvet = {
  fabric: 'velvet',
  color: '#090708',
  material: {
    roughness: 0.92,
    weaveNormalStrength: 0.17,
    weaveContrast: 0.09,
    specularStrength: 0.055,
    rimTransmission: 0.035,
    secondaryLobe: false,
  },
}
export const regions = {
  whole: {...velvet, name: 'Velvet ribbon', fit: {height: 50, clearance: 0, thickness: 1.4}},
  piping: {...velvet, name: 'Rolled edges', color: '#130e0f'},
}

// A short black pile absorbs most of the specular return face-on. At a
// grazing angle let the existing velvet fibre highlights show through.
export function finish(material: MeshStandardMaterial): void {
  const base = material.onBeforeCompile as ShaderCompile
  material.customProgramCacheKey = () => 'humanoit-velvet-ribbon'
  material.onBeforeCompile = shader => {
    base(shader)
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <lights_physical_fragment>',
      `
      #include <lights_physical_fragment>
      if(g_kind==FAB_VELVET){
        vec2 pile=clothUV*vec2(3100.,2260.)*(g_weaveTiling/12.);
        float fleck=(clothRandom(floor(pile))-.5)*clothResolved(pile);
        float nap=mix(.14,.54,grazing*grazing)*(1.+1.4*fleck*g_weaveContrast);
        material.specularColor*=mix(nap,1.,metalnessFactor);
      }
    `,
    )
  }
}

export function cut(b: NightBuilder, body: NightBody, frame: NightFrame, item: NightItem): void {
  const {ring} = neckline(body, frame)
  const {height, thickness, clearance: extra} = item.regions.whole.fit as ChokerFit
  const outline: [number, number][] = [
    [0, 0],
    [0.2, -0.97],
    [0.65, -1],
    [1, -0.97],
    [1.12, -0.86],
    [1.26, 0],
    [1.12, 0.86],
    [1, 0.97],
    [0.65, 1],
    [0.2, 0.97],
  ]
  const point = (a: number, depth: number, h: number) =>
    ring(
      a,
      0.014 + (height - 50) * 0.00022 - 0.012 * Math.cos(a) + h * 0.0078,
      clearance + extra * 0.001 + thickness * depth * 0.001,
    )
  const n = 96
  sweep(b, 'whole', n, outline.length, (a, j) => point(a + Math.PI, ...outline[j]))
  for (const side of [-1, 1])
    cord(
      b,
      'piping',
      Array.from({length: n}, (_, i) => point((i * tau) / n, 1, side * 0.91)),
      0.00052,
    )
}
