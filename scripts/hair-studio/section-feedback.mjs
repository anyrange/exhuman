// node scripts/hair-studio/section-feedback.mjs
// Run the shipping WebGL2 detail vertex shader on a small deterministic
// fixture. Read back its centerlines (before ribbon expansion) and compare
// every submitted row with the CPU contact and projection calculations.
import assert from 'node:assert/strict'
import * as T from 'three'
import {chromium} from 'playwright-core'
import {N,stride} from '../../src/hair-studio/curves.js'
import {detailVertex} from '../../src/hair-studio/locks/render-shaders.js'
import {viewDirections,blockSize,blocksPerFiber,resolution} from '../../src/hair-studio/locks/view-bins.js'
import {detailSections,laneBit} from '../../src/hair-studio/locks/render-sections.js'
import {guardTip,projectBend,sectionRisks} from '../../src/hair-studio/locks/contact-bends.js'
import {createLockField} from '../../src/hair-studio/locks/field.js'
import {projectSupport,supportWidth,supportHeight} from '../../src/hair-studio/locks/support.js'

const count=6,out=new Float32Array(count*stride),ids=Uint16Array.from({length:count},(_,i)=>i)
for(let i=0;i<count;i++)for(let j=0;j<N;j++){
  const k=i*stride+j*3
  if(i<3){
    const x=j===0?-.066:j===1?-.022:j===2?.022:.066
    out.set([x,1.32+.005*i,.058],k)
  }else out.set([.04,1.71-.003*j,.024+(i===4 ? .011*Math.sin(1.2*j) : 0)],k)
}
out.set([.082,1.32,.058],stride-3)
const blank=()=>new Float32Array(count*stride)
const frames={centers:out.slice(),normals:blank(),binormals:blank(),tangents:blank(),
  kinds:Array.from(ids,i=>i===4?'curl':'straight')}
for(let j=0;j<out.length;j+=3){
  frames.normals[j]=frames.binormals[j+1]=frames.tangents[j+2]=1
}
const directions=viewDirections()
const masks=new Uint32Array(2*directions.length/3)
for(let i=0;i<masks.length;i+=2){masks[i]=0xffffffff;masks[i+1]=15}
const rig={parent:ids,frames},fiberLocks=ids,exposure={directions,masks,blockSize,blocksPerFiber,resolution}
const fibers={out,ids},bake={rig,fiberLocks,exposure}
const view=detailSections(bake,fibers,null,5),{selection}=view
const risk=sectionRisks(out,null)
const field=createLockField()
function ridge(z){
  const g=new T.BoxGeometry(.004,.08,.124).translate(0,1.32,z)
  return field([{positions:g.attributes.position.array,index:g.index.array}]).support()
}
const supportA=ridge(0),supportB=ridge(.002)
const pos=new Float32Array(count*N*12),placed=out.slice()
// Force the last point onto the far side of the synthetic shoulder.
placed[stride-1]-=.12
for(let i=0;i<count*N;i++){
  const k=i*12
  for(let d=0;d<3;d++){
    pos[k+5*d]=1
    pos[k+4*d+3]=placed[i*3+d]
  }
}

const browser=await chromium.launch({channel:'chrome',headless:true})
let checked=0,maxError=0,bends=0,guards=0,rounds=0
function tangent(station){
  const bits=view.texture.image.data[4*station+3]
  const x=(bits%2048)/1023-1,y=Math.floor(bits/2048)/1023-1
  const z=1-Math.abs(x)-Math.abs(y)
  const q=Math.min(0,z)
  return new T.Vector3(x+Math.sign(x)*q,y+Math.sign(y)*q,z).normalize()
}
try{
  const page=await browser.newPage()
  const marker='  float t=(float(j)-.5*bend)'
  assert.ok(detailVertex.includes(marker))
  const vs=`#version 300 es
precision highp float;
precision highp int;
#define SECTIONS 1
#define varying out
uniform mat4 modelViewMatrix,projectionMatrix,viewMatrix;
uniform bool isOrthographic;
out vec4 rowProbe;
`+detailVertex.replace(marker,'  rowProbe=vec4(p, float(j)-.5*bend);\n'+marker)
  const gpu=await page.evaluate(source=>{
    const gl=document.createElement('canvas').getContext('webgl2')
    if(!gl)throw Error('No WebGL2')
    const program=gl.createProgram()
    for(const [type,src] of [[gl.VERTEX_SHADER,source],[gl.FRAGMENT_SHADER,
      '#version 300 es\nprecision highp float;out vec4 c;void main(){c=vec4(1.);}']]){
      const shader=gl.createShader(type)
      gl.shaderSource(shader,src);gl.compileShader(shader)
      if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader))
      gl.attachShader(program,shader)
    }
    gl.transformFeedbackVaryings(program,['rowProbe'],gl.INTERLEAVED_ATTRIBS)
    gl.linkProgram(program)
    if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program))
    gl.useProgram(program)
    const loc=k=>gl.getUniformLocation(program,k)
    for(const name of ['modelViewMatrix','viewMatrix','projectionMatrix'])
      gl.uniformMatrix4fv(loc(name),false,[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1])
    // Keep inactive samplers of different types on distinct texture units.
    gl.uniform1i(loc('bodyField'),12)
    gl.enable(gl.RASTERIZER_DISCARD)
    window.feedback=({maps,active,t,stride,n})=>{
      let unit=0
      const textures=[]
      for(const [name,width,height,data,format] of maps){
        const tex=gl.createTexture()
        textures.push(tex)
        gl.activeTexture(gl.TEXTURE0+unit)
        gl.bindTexture(gl.TEXTURE_2D,tex)
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST)
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST)
        gl.texImage2D(gl.TEXTURE_2D,0,gl[format],width,height,0,format==='R32F'?gl.RED:gl.RGBA,
          format==='RGBA8'?gl.UNSIGNED_BYTE:gl.FLOAT,format==='RGBA8'?new Uint8Array(data):new Float32Array(data))
        gl.uniform1i(loc(name),unit++)
      }
      gl.uniform1i(loc('checkSupport'),active)
      gl.uniform1f(loc('supportMix'),t)
      gl.uniform1f(loc('curveDetail'),1)
      gl.uniform1i(loc('detailStride'),stride)
      const buf=gl.createBuffer(),vertices=(4/stride+1)*2
      const result=new Float32Array(n*vertices*4)
      gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER,buf)
      gl.bufferData(gl.TRANSFORM_FEEDBACK_BUFFER,result.byteLength,gl.DYNAMIC_READ)
      gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER,0,buf)
      gl.beginTransformFeedback(gl.POINTS)
      gl.drawArraysInstanced(gl.POINTS,0,vertices,n)
      gl.endTransformFeedback()
      gl.getBufferSubData(gl.TRANSFORM_FEEDBACK_BUFFER,0,result)
      gl.deleteBuffer(buf)
      textures.forEach(tex=>gl.deleteTexture(tex))
      const error=gl.getError()
      if(error)throw Error('WebGL '+error)
      return Array.from(result)
    }
    const ext=gl.getExtension('WEBGL_debug_renderer_info')
    return ext&&gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)
  },vs)

  for(const level of [0,15])for(const t of [-1,0,.37,1]){
    const active=t>=0,ratio=level?2:1,n=selection.select(.1,.1,.8,level,active)
    const maps=[
      ['framesMap',3*N,count,Array.from(pos),'RGBA32F'],
      ['supportA',supportWidth,supportHeight,Array.from(supportA),'RGBA8'],
      ['supportB',supportWidth,supportHeight,Array.from(supportB),'RGBA8']]
    for(const [name,texture] of Object.entries({...view.maps,detailPath:view.texture})){
      const {width,height,data}=texture.image
      maps.push([name,width,height,Array.from(data),texture.format===T.RedFormat?'R32F':'RGBA32F'])
    }
    const result=await page.evaluate(o=>feedback(o),{maps,active,t,stride:ratio,n})
    const rows=4/ratio+1
    let previous=-1,lastEnd
    for(let i=0;i<n;i++){
      const code=selection.drawList.image.data[i],lane=Math.floor(code/laneBit)
      const section=Math.floor((code%laneBit)/8),id=Math.floor(section/blocksPerFiber)
      const first=(section%blocksPerFiber)*blockSize
      if(previous!==section){
        assert.equal(previous+1,section)
        previous=section
      }
      const round=lane>=7
      if(round)assert.equal(id,4)
      else assert.equal(lane>=3,active&&!!risk[section])
      const step=lane>=3?.5:lane?1:ratio
      const start=first+(lane>=3?(lane-(round?7:3))*step*(rows-1):lane===2?2:0)
      if(start!==0)assert.equal(lastEnd,start)
      for(let row=0;row<rows;row++){
        const station=Math.min(N-1,start+step*row),j=Math.ceil(station)
        const k=id*stride+3*j
        let p=placed.slice(k,k+3),blend=0
        if(round&&j>station){
          const a=new T.Vector3().fromArray(placed,k-3),b=new T.Vector3().fromArray(placed,k)
          const length=a.distanceTo(b)
          a.lerp(b,.5).addScaledVector(tangent(k/3-1).sub(tangent(k/3)),Math.min(.003,.125*length)).toArray(p)
          rounds++;blend=1
        }else if(active&&j){
          projectSupport(p,0,supportA,supportB,t)
          const prev=placed.slice(k-3,k)
          if(j>1)projectSupport(prev,0,supportA,supportB,t)
          if(j===N-1&&guardTip(p,prev,view.maps.fiberInfo.image.data[4*id+3],supportA,supportB,t))guards++
          if(j>station){
            const mid=new Float32Array(3)
            blend=projectBend(mid,prev,p,supportA,supportB,t)
            if(blend)bends++
            p=mid
          }
        }
        const index=8*(i*rows+row)
        for(let side=0;side<2;side++,checked++){
          const h=index+4*side
          const error=Math.hypot(result[h]-p[0],result[h+1]-p[1],result[h+2]-p[2])
          maxError=Math.max(error,maxError)
          assert.ok(error<.000005&&Math.abs(result[h+3]-(j-.5*blend))<1e-4,
            JSON.stringify({id,level,t,j,lane,row,error,actual:result.slice(h,h+4),p,blend}))
        }
        lastEnd=station
      }
    }
    assert.equal(lastEnd,N-1)
    assert.equal(previous+1,blocksPerFiber*count)
  }
  assert.ok(bends&&guards&&rounds)
  console.log({gpu,checked,bends,guards,rounds,maxErrorMm:maxError*1000})
}finally{
  await browser.close()
}
