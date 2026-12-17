import * as T from 'three'
import {profile} from './kernel.js'

// Separable SSS from Jimenez and Gutierrez, adapted for an orthographic
// portrait camera. Accumulate diffuse only. Preserve the original specular
// shading, the groom, eyes, transparency, MSAA and the editor overlays.
const sampleGLSL=`
uniform vec4 profileWeights[17];
uniform vec2 pixelScale;
uniform sampler2D diffuseInput;
uniform vec2 filterStep;
vec3 diffuseAlong(vec2 uv,vec4 center,vec2 stepUV){
  vec3 sum=center.rgb*profileWeights[0].rgb;
  for(int i=1;i<17;i++){
    vec4 k=profileWeights[i];
    vec4 v=texture2D(diffuseInput,uv+stepUV*k.w);
    float delta=abs(center.a-v.a);
    float limit=.003+.004*abs(k.w);
    float keep=1.-smoothstep(limit,limit*2.,delta);
    sum+=mix(center.rgb,v.rgb,keep)*k.rgb;
  }
  return sum;
}`
export function createScatter(gl,mesh,accessories){
  if(!gl.extensions.has('EXT_color_buffer_float'))return null
  const target=depthBuffer=>new T.WebGLRenderTarget(1,1,{type:T.HalfFloatType,depthBuffer})
  const light=target(true),horizontal=target(false)
  const uniforms={
    diffuseInput:{value:null},filterStep:{value:new T.Vector2()},
    pixelScale:{value:new T.Vector2()},profileWeights:{value:profile.map(v=>new T.Vector4(...v))},
    writingDiffuse:{value:false},scatterMix:{value:0}
  }
  const filter=new T.ShaderMaterial({
    uniforms,depthTest:false,depthWrite:false,
    vertexShader:'void main(){gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader:sampleGLSL+`
    void main(){
      vec2 uv=gl_FragCoord.xy*pixelScale;
      vec4 c=texture2D(diffuseInput,uv);
      gl_FragColor=vec4(diffuseAlong(uv,c,vec2(filterStep.x,0.)),c.a);
    }`
  })
  const quad=new T.Mesh(new T.PlaneGeometry(2,2),filter)
  quad.frustumCulled=false
  const material=mesh.material,original=material.onBeforeCompile
  material.customProgramCacheKey=()=> 'portrait-sss-v1'
  material.onBeforeCompile=(shader,renderer)=>{
    original(shader,renderer)
    Object.assign(shader.uniforms,uniforms)
    shader.fragmentShader=sampleGLSL+'\nuniform bool writingDiffuse;uniform float scatterMix;\n'+shader.fragmentShader.replace('#include <opaque_fragment>',`
      if(writingDiffuse){
        gl_FragColor=vec4(totalDiffuse,vViewPosition.z);
        return;
      }
      if(scatterMix>0. && skinLight.z<.5){
        vec2 uv=gl_FragCoord.xy*pixelScale;
        vec4 sampleCenter=texture2D(diffuseInput,uv);
        vec3 soft=diffuseAlong(uv,sampleCenter,vec2(0.,filterStep.y));
        float weight=1.-smoothstep(.002,.006,abs(sampleCenter.a-vViewPosition.z));
        outgoingLight+=weight*scatterMix*(1.-.9*lipCoating(vForm))*(soft-totalDiffuse);
      }
      #include <opaque_fragment>`)
  }
  material.addEventListener('dispose',()=>{light.dispose();horizontal.dispose();quad.geometry.dispose();filter.dispose()})
  return function prepare(scene,camera,height,amount){
    uniforms.scatterMix.value=T.MathUtils.clamp(amount*.01,0,1)
    if(!(amount>0))return
    const {width:w,height:h}=gl.domElement
    // Bound memory use on large retina displays. A physical millimetre
    // has the same projected radius regardless of render resolution.
    const ratio=Math.min(1,1800/Math.max(w,h))
    const tw=Math.max(1,Math.round(w*ratio)),th=Math.max(1,Math.round(h*ratio))
    light.setSize(tw,th);horizontal.setSize(tw,th)
    uniforms.filterStep.value.set(4.8*h/(height*w),4.8/height)
    const visible=accessories.visible,previous=gl.getRenderTarget()
    try{
      accessories.visible=false
      uniforms.diffuseInput.value=null
      uniforms.writingDiffuse.value=true
      gl.setRenderTarget(light)
      gl.render(scene,camera)
      uniforms.writingDiffuse.value=false
      uniforms.diffuseInput.value=light.texture
      uniforms.pixelScale.value.set(1/tw,1/th)
      gl.setRenderTarget(horizontal)
      gl.render(quad,camera)
      uniforms.diffuseInput.value=horizontal.texture
      uniforms.pixelScale.value.set(1/w,1/h)
    }finally{
      accessories.visible=visible
      uniforms.writingDiffuse.value=false
      gl.setRenderTarget(previous)
    }
  }
}
