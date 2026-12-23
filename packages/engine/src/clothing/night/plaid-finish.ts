import type {MeshStandardMaterial} from 'three'

// A yarn-dyed check in pattern space: broad bands of the second color with dark lines, light threads
// between them, with the warp and the weft mixed by a twill. Every line is averaged over the pixel.
const helpers = /* glsl */ `
  float plaidBand(float at,float centre,float width,float px){
    float d=abs(fract(at-centre+.5)-.5);
    return clamp((width*.5-d)/px+.5,0.,1.)*min(1.,width/px);
  }
  vec3 plaidYarn(float at,vec3 ground,vec3 second,float px){
    vec3 yarn=ground;
    yarn=mix(yarn,second,plaidBand(at,.25,.4,px));
    // Two dark lines cross the light band, and a warm one runs along both of its edges.
    yarn=mix(yarn,ground*.8,plaidBand(at,.19,.034,px)+plaidBand(at,.31,.034,px));
    yarn=mix(yarn,second*vec3(.5,.36,.29),plaidBand(at,.045,.034,px)+plaidBand(at,.455,.034,px));
    // Light threads in the dark band.
    yarn=mix(yarn,mix(ground,vec3(.8,.76,.72),.6),plaidBand(at,.68,.018,px)+plaidBand(at,.82,.018,px));
    return yarn;
  }
`
const check = /* glsl */ `
  if(g_kind==FAB_WOVEN&&!g_colorMapSet){
    vec2 plaidAt=vFabricUV/vec2(.054,.057);
    vec2 plaidPx=max(vec2(.004),fwidth(plaidAt));
    vec2 fibre=vFabricUV*vec2(900.,900.);
    float fuzz=(clothRandom(floor(fibre))-.5)*clothResolved(fibre);
    plaidAt+=.012*fuzz;
    vec3 warp=plaidYarn(plaidAt.x,diffuse,g_stripeColor,plaidPx.x),weft=plaidYarn(plaidAt.y,diffuse,g_stripeColor,plaidPx.y);
    float twill=(vFabricUV.x+vFabricUV.y)*620.;
    float over=.5+.4*cos(6.2831853*twill)*(1.-smoothstep(.15,.6,fwidth(twill)));
    diffuseColor.rgb*=mix(warp,weft,over)/max(diffuse,vec3(.004))*(1.+.3*fuzz);
  }
`
export function finish(material: MeshStandardMaterial, region: string): void {
  if (region === 'stitches' || region === 'buttons') return
  const compile = material.onBeforeCompile,
    cache = material.customProgramCacheKey
  material.customProgramCacheKey = () => cache.call(material) + '-yarn-check'
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material, shader, renderer)
    shader.fragmentShader = shader.fragmentShader
      .replace('vec3 clothHeat(', helpers + 'vec3 clothHeat(')
      .replace('#include <normal_fragment_maps>', check + '\n#include <normal_fragment_maps>')
  }
}
