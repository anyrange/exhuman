import type {MeshStandardMaterial} from 'three'

// Rigid denim: slubs run down the warp, and the dye took unevenly. In pattern space, so nothing slides
// over the cloth in a pose.
const dye = /* glsl */ `
  if(g_kind==FAB_DENIM){
    vec2 at=vFabricUV;
    float slub=denimNoise(at*vec2(1150.,150.))*.5+denimNoise(at*vec2(520.,90.))*.35;
    float pick=denimNoise(at*vec2(900.,900.))*clothResolved(at*vec2(450.,450.));
    float cloud=denimNoise(at*vec2(31.,17.))*.6+denimNoise(at*vec2(90.,60.))*.4;
    // Lighter where the front of the thigh and the seat rub, on both legs alike.
    float across=abs(at.x);
    float rub=exp(-pow((across-.13)/.055,2.))*smoothstep(.42,.6,at.y)*(1.-smoothstep(.74,.9,at.y));
    float worn=1.+.42*slub+.34*pick+.2*cloud+.3*rub;
    if(!g_colorMapSet)diffuseColor.rgb=diffuseColor.rgb*worn+vec3(.0045,.005,.0055)*max(0.,slub+.4*pick);
    if(!g_roughnessMapSet)roughnessFactor=clamp(roughnessFactor+.06*slub,.4,1.);
  }
  #include <lights_physical_fragment>
  if(g_kind==FAB_DENIM)material.specularColor*=.4;
`
const noise = /* glsl */ `
  float denimNoise(vec2 p){
    vec2 i=floor(p),f=smoothstep(0.,1.,fract(p));
    return mix(mix(clothRandom(i),clothRandom(i+vec2(1,0)),f.x),
               mix(clothRandom(i+vec2(0,1)),clothRandom(i+1.),f.x),f.y)-.5;
  }
`
export function finish(material: MeshStandardMaterial, region: string): void {
  if (region === 'hardware' || region === 'stitches') return
  const compile = material.onBeforeCompile,
    cache = material.customProgramCacheKey
  material.customProgramCacheKey = () => cache.call(material) + '-rigid-denim'
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material, shader, renderer)
    shader.fragmentShader = shader.fragmentShader
      .replace('vec3 clothHeat(', noise + 'vec3 clothHeat(')
      .replace('#include <lights_physical_fragment>', dye)
  }
}
