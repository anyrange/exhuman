import type {MeshStandardMaterial} from 'three'

// Knitted ribs: raised columns of stitches with a shadow between them, in pattern space. Far away, where
// a rib is smaller than a pixel, only its average shade is left.
const shade = (period: number, depth: number, stitch: number) => /* glsl */ `
  #include <normal_fragment_maps>
  {
    vec2 ribAt=vFabricUV/vec2(${period.toFixed(5)},${stitch.toFixed(5)});
    float ribSeen=1.-smoothstep(.28,.62,length(fwidth(ribAt)*vec2(1.,.55)));
    float ribTurn=6.2831853*ribAt.x,column=cos(ribTurn);
    // The two legs of each stitch lean towards the middle of its column.
    float lean=abs(fract(ribAt.x)-.5)*2.,loop=cos(6.2831853*(ribAt.y+.42*lean));
    float ribHeight=(pow(.5+.5*column,.7)+.05*loop*smoothstep(-.4,.6,column))*${(period * depth).toFixed(6)}*ribSeen;
    vec3 ribX=dFdx(-vViewPosition),ribY=dFdy(-vViewPosition);
    vec3 r1=cross(ribY,normal),r2=cross(normal,ribX);
    float ribDet=dot(ribX,r1)*faceDirection;
    vec3 ribGrad=sign(ribDet)*(dFdx(ribHeight)*r1+dFdy(ribHeight)*r2);
    normal=normalize(abs(ribDet)*normal-ribGrad);
    diffuseColor.rgb*=mix(.93,mix(.76,1.02,smoothstep(-1.,.4,column))*(1.+.025*loop),ribSeen);
  }
`
export function ribbed(material: MeshStandardMaterial, period: number, depth = 0.3, stitch = period * 0.8): void {
  const compile = material.onBeforeCompile,
    cache = material.customProgramCacheKey
  material.customProgramCacheKey = () => `${cache.call(material)}-rib-${period}-${depth}-${stitch}`
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material, shader, renderer)
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <normal_fragment_maps>',
      shade(period, depth, stitch),
    )
  }
}
