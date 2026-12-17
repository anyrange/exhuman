import test from 'node:test'
import assert from 'node:assert/strict'
import {chunks} from '../../src/rig/sparse.js'
import {N,stride,settings} from '../../src/hair-studio/curves.js'
import {buildLocks} from '../../src/hair-studio/locks/build.js'
import {gameRig,clipFor} from '../../src/hair-studio/locks/game-rig.js'
import {portraitGlb} from '../../src/hair-studio/locks/game-portrait.js'

const count=120
const fibers={out:new Float32Array(count*stride),ids:new Uint16Array(count),cut:'custom',
  holds:Float32Array.of(.2,.2),zones:Uint8Array.of(2,2),keys:Uint32Array.from({length:count},(_,i)=>i)}
for(let i=0;i<count;i++){
  const side=i%2?1:-1
  fibers.ids[i]=i%2
  for(let j=0;j<N;j++){
    const t=j/(N-1)
    fibers.out.set([side*(.026+.07*Math.sin(t*2.1)+.003*Math.sin(i)),1.715-.25*t,
      .02-.0017*(i>>1)+.004*Math.sin(10*t)],i*stride+j*3)
  }
}
const look={hairColor:'#9d6437',groom:settings('custom')}
const bake=buildLocks(fibers)
const locks=bake.clusters.groups.length
const rest=new Float32Array(locks*N*4)
const swing=Float32Array.from(rest,(_,i)=>i%4?0:.02*(Math.floor(i/4)%N)/(N-1))
const clip=clipFor(locks,{motion:[rest,swing],fps:10,loop:true,clipName:'Portrait loop'})

function read({json,bin},id){
  const a=json.accessors[id],view=json.bufferViews[a.bufferView]
  const Type=({5121:Uint8Array,5123:Uint16Array,5126:Float32Array})[a.componentType]
  return new Type(bin.buffer,bin.byteOffset+view.byteOffset,view.byteLength/Type.BYTES_PER_ELEMENT)
}

test('portable portrait GLB uses fitted strips and real detail strokes with no mass shell',async()=>{
  const original=fibers.out.slice(),cached=bake.cards.atlas.coverage.slice()
  const {bytes,level}=await portraitGlb(bake,fibers,look,clip)
  assert.deepEqual(fibers.out,original)
  assert.deepEqual(bake.cards.atlas.coverage,cached)
  assert.equal(level.file,'portrait.glb')
  assert.equal(level.minHeadPixels,270)
  assert.equal(level.coreVertices,0)
  assert.equal(level.primitives,2)
  assert.ok(level.cards>0&&level.strokes>0&&level.strokes<=count)
  assert.ok(level.vertices<=64000&&level.triangles<=90000)
  assert.ok(level.animatedJoints>0&&level.animatedJoints<=32)
  assert.equal(level.bytes,bytes.length)
  assert.ok(bytes.length<=24*1024**2)
  const glb=chunks(bytes),{json,bin}=glb
  assert.equal(json.extensionsRequired,undefined)
  assert.deepEqual(json.extensionsUsed,['KHR_materials_anisotropy'])
  assert.equal(json.images.length,level.textures)
  assert.equal(json.skins[0].joints.length,level.animatedJoints+1)
  assert.equal(json.animations[0].name,clip.name)
  for(const sampler of json.animations[0].samplers){
    const times=read(glb,sampler.input),keys=read(glb,sampler.output)
    assert.equal(times.length,3)
    assert.ok(Math.abs(times[2]-.2)<1e-6)
    const step=keys.length/times.length
    assert.deepEqual(keys.slice(-step),keys.slice(0,step))
  }
  let vertices=0,triangles=0,textureBytes=0
  for(const [i,image] of json.images.entries()){
    const view=json.bufferViews[image.bufferView]
    const data=new DataView(bin.buffer,bin.byteOffset+view.byteOffset,view.byteLength)
    assert.equal(data.getUint32(0),0x89504e47)
    const size=[2048,1024,128,128][i]
    assert.equal(data.getUint32(16),size)
    assert.equal(data.getUint32(20),size)
    assert.equal(data.getUint8(25),i%2?6:4)
    textureBytes+=4*size**2
  }
  assert.equal(textureBytes,level.textureBytesRGBA8BaseLevel)
  for(const primitive of json.meshes[0].primitives){
    const a=primitive.attributes,n=json.accessors[a.POSITION].count
    const mat=json.materials[primitive.material]
    assert.equal(mat.alphaMode,'BLEND')
    assert.ok(mat.extensions.KHR_materials_anisotropy.anisotropyTexture)
    for(const id of Object.values(a))assert.equal(json.accessors[id].count,n)
    const indices=read(glb,primitive.indices)
    assert.ok(indices.every(i=>i<n))
    assert.ok(read(glb,a.POSITION).every(x=>Math.abs(x)<.5))
    assert.ok(read(glb,a.JOINTS_0).every(j=>j<=level.animatedJoints))
    const weights=read(glb,a.WEIGHTS_0),tangent=read(glb,a.TANGENT),normal=read(glb,a.NORMAL)
    for(let j=0;j<n;j++){
      assert.equal(weights.slice(j*4,j*4+4).reduce((a,b)=>a+b,0),255)
      const [x,y,z]=normal.subarray(3*j,3*j+3),[u,v,w,h]=tangent.subarray(4*j,4*j+4)
      assert.ok(Math.abs(x*u+y*v+z*w)<1e-5)
      assert.ok(Math.abs(Math.hypot(x,y,z)-1)<1e-5)
      assert.ok(Math.abs(Math.hypot(u,v,w)-1)<1e-5)
      assert.equal(h,1)
    }
    vertices+=n
    triangles+=indices.length/3
  }
  assert.equal(vertices,level.vertices)
  assert.equal(triangles,level.triangles)
})

test('portrait strip rails and detail vertices share the same fitted knot transform',()=>{
  const rig=gameRig(bake,clip,true,{portrait:true})
  const binding=rig.bind({lockIds:[0,0,0],stations:[0,22,22],
    positions:[0,1.715,.02,-.15,1.49,-.05,.15,1.49,.05]})
  assert.deepEqual([...binding.weights.slice(0,4)],[255,0,0,0])
  assert.equal(binding.joints[0],0)
  for(const data of [binding.weights,binding.joints])assert.deepEqual(data.slice(4,8),data.slice(8,12))
  assert.ok(binding.joints.slice(4).some(j=>j>0))
})
