// From Humanoit run node scripts/hair-studio/portrait-pose-check.mjs [fixture-folder] [--shaders]
// The optional compiler check uses glslangValidator and spirv-val on PATH.
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {deserialize} from 'node:v8'
import {Quaternion,Vector3} from 'three'
import {hybridHair} from '../../src/hair-studio/locks/render.js'
import {bakePortraitData} from '../../src/hair-studio/locks/portrait-bake.js'
import {validatePortraitPose,portraitPoseGLSL,portraitPoseHLSL} from '../../src/hair-studio/locks/portrait-pose.js'

const args=process.argv.slice(2)
const folder=resolve(args.find(a=>!a.startsWith('--'))??'output/playwright/hair-portrait')
const out=join(folder,'pose')
mkdirSync(out,{recursive:true})
const load=name=>deserialize(readFileSync(join(folder,name+'.bin')))
const hash=value=>createHash('sha256').update(value).digest('hex')
const {bake,fibers,look}=load('fitted'),clip=load('motion')
// Read the binary independently of the viewer, just as an engine would.
const {bytes}=bakePortraitData(bake,fibers,look,clip)
const header=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
assert.equal(header.getUint32(0,true),0x31504855)
const end=8+header.getUint32(4,true),start=(end+3)&~3
const {pose,layout}=JSON.parse(new TextDecoder().decode(bytes.subarray(8,end)))
function read(name,type,ArrayType){
  const record=layout[name]
  assert.equal(record.type,type)
  assert.ok(start+record.offset+record.count*ArrayType.BYTES_PER_ELEMENT<=bytes.length)
  return new ArrayType(bytes.buffer,bytes.byteOffset+start+record.offset,record.count)
}
const index=read('poseIndex','u32',Uint32Array),data=read('poseData','u16',Uint16Array)
validatePortraitPose({...pose,index,data})
const {width,height,origin,step,keys,stride,stations}=pose

// Compare every station against the actual live editor palette. Accumulate
// differences of its three offset columns and center, then apply these to
// the fitted card geometry before projection onto clothing or the scalp.
const view=hybridHair(bake,fibers)
const core=view.mesh.children[0],map=core.material.uniforms.framesMap.value.image.data
const {path,lockId}=core.geometry.attributes
const norm=new Vector3(),bin=new Vector3(),tangent=new Vector3(),q=new Quaternion()
const errors=new Float64Array(map.length),{max,sqrt,fround}=Math
// 0.1 micron bins bound memory independently of the length of the clip.
const histogram=new Float64Array(10001)
function percentile(fraction){
  let n=Math.ceil(path.count*keys*fraction)
  for(let i=0;i<histogram.length-1;i++)if((n-=histogram[i])<=0)return i/10
  throw Error('Card vertex error percentile exceeds 1 mm')
}
let center=0,basis=0,axis=0,vertex=0
try{
  assert.deepEqual(read('cardLock','u16',Uint16Array),lockId.array)
  assert.deepEqual(read('path','f32',Float32Array),path.array)
  for(let key=0;key<keys;key++){
    view.applyMotion(clip.motion[key],clip.fan?.[key])
    for(let s=0;s<index.length;s++){
      const sample=(index[s]>>>1)+(index[s]&1)*key*stride
      const x=2*(sample&2047),y=sample>>>11,i=4*(x+width*y)
      assert.ok(x+1<width&&y<height)
      const spread=(data[i+3]&255)*.4/255,slip=((data[i+3]>>>8)-128)*.45/127
      q.set(data[i+4]-32767.5,data[i+5]-32767.5,data[i+6]-32767.5,data[i+7]-32767.5).normalize()
      norm.set(1,0,0).applyQuaternion(q)
      bin.set(0,1,0).applyQuaternion(q)
      tangent.set(0,0,1).applyQuaternion(q)
      let dp=0,dn=0,db=0,dt=0,dw=0
      for(let d=0;d<3;d++){
        const j=12*s+d,h=12*s+4*d+3,n=norm.getComponent(d),t=tangent.getComponent(d)
        const p=fround(origin[d]+fround(step[d]*data[i+d]))
        dp+=(errors[h]=p-map[h])**2
        dn+=(n-view.frames.normals[3*s+d])**2
        db+=(errors[j+4]=bin.getComponent(d)-map[j+4])**2
        dt+=(errors[j+8]=t-map[j+8])**2
        dw+=(errors[j]=n*(1+spread)+t*slip-map[j])**2
      }
      center=max(center,dp);basis=max(basis,dn,db,dt);axis=max(axis,dw)
    }
    for(let i=0;i<path.count;i++){
      const j=12*(stations*lockId.getX(i)+path.getW(i))
      let squared=0
      for(let d=0;d<3;d++)squared+=(errors[j+4*d+3]+errors[j+d]*path.getX(i)+
        errors[j+d+4]*path.getY(i)+errors[j+d+8]*path.getZ(i))**2
      histogram[Math.min(10000,Math.round(sqrt(squared)*1e7))]++
      vertex=max(vertex,squared)
    }
  }
}finally{view.dispose()}
assert.ok(sqrt(center)<.51*Math.hypot(...step)+3e-7&&sqrt(basis)<.00008&&sqrt(axis)<.0019)
assert.ok(Number.isFinite(vertex))
const results={container:'UHP1',cardBindingsMatch:true,pose,bytes:index.byteLength+data.byteLength,
  indexSha256:hash(index),dataSha256:hash(data),
  stationsCompared:index.length*keys,cardVerticesCompared:path.count*keys,
  maxCenterMicrons:1e6*sqrt(center),maxBasisVectorError:sqrt(basis),maxWidthAxisError:sqrt(axis),
  cardVertexMicronsBeforeProjection:{p50:percentile(.5),p95:percentile(.95),p99:percentile(.99),max:1e6*sqrt(vertex)},
  hlslSha256:hash(portraitPoseHLSL),glslSha256:hash(portraitPoseGLSL)}

if(args.includes('--shaders')){
  const commands=[]
  function run(name,...argv){
    const {error,status,stdout,stderr}=spawnSync(name,argv,{cwd:out,encoding:'utf8'})
    if(error)throw error
    assert.equal(status,0,stdout+stderr)
    commands.push({name,argv,stdout,stderr,exitCode:status})
  }
  writeFileSync(join(out,'pose.vert.hlsl'),portraitPoseHLSL+`
float4 main(uint id: SV_VertexID): SV_Position{
  float3 p,w;float3x3 m;
  samplePose(int(id/24),int(id%24),p,m,w);
  return float4(p+mul(m,float3(0,0.01,0.01))+w*0.01,1);
}`)
  writeFileSync(join(out,'pose.vert'),'#version 300 es\nprecision highp float;\nprecision highp int;\n'+portraitPoseGLSL+`
void main(){
  vec3 p,w;mat3 m;
  samplePose(gl_VertexID/24,gl_VertexID%24,p,m,w);
  gl_Position=vec4(p+m*vec3(0,0.01,0.01)+w*0.01,1.0);
}`)
  run('glslangValidator','--version')
  run('spirv-val','--version')
  run('glslangValidator','-D','-S','vert','-V','--auto-map-bindings','--auto-map-locations','-e','main','pose.vert.hlsl','-o','pose.spv')
  run('spirv-val','--target-env','vulkan1.0','pose.spv')
  run('glslangValidator','-S','vert','pose.vert')
  writeFileSync(join(out,'palette.comp.hlsl'),'#define UHP_WRITE_PALETTE\n'+portraitPoseHLSL)
  writeFileSync(join(out,'palette.comp'),'#version 310 es\nprecision highp float;\nprecision highp int;\n#define UHP_WRITE_PALETTE\n'+portraitPoseGLSL)
  writeFileSync(join(out,'palette.vert.hlsl'),'#define UHP_READ_PALETTE\n'+readFileSync(join(out,'pose.vert.hlsl'),'utf8'))
  writeFileSync(join(out,'palette.vert'),readFileSync(join(out,'pose.vert'),'utf8')
    .replace('#version 300 es','#version 300 es\n#define UHP_READ_PALETTE'))
  for(const stage of ['comp','vert']){
    const name='palette.'+stage
    run('glslangValidator','-D','-S',stage,'-V','--auto-map-bindings','--auto-map-locations','-e','main',name+'.hlsl','-o',name+'.spv')
    run('spirv-val','--target-env','vulkan1.0',name+'.spv')
    run('glslangValidator','-S',stage,name)
  }
  results.shaderValidation={commands,spirvSha256:hash(readFileSync(join(out,'pose.spv')))}
}
const json=JSON.stringify(results,null,2)
writeFileSync(join(out,'pose-check.json'),json+'\n')
console.log(json)
