import test from 'node:test'
import assert from 'node:assert/strict'
import {BufferAttribute,BufferGeometry,Mesh,OrthographicCamera,PerspectiveCamera,Vector3} from 'three'
import {preparePreview} from '../../src/clothing/night/choker.js'
import {cord,cordSides,tau} from '../../src/clothing/night/choker-fit.js'

// Synthetic closed cords, with a different bend on each strand.
function fixture(){
  const positions=[],indices=[],regions=[]
  const builder={
    regions,occlusion:[],
    vertex(key,p){positions.push(p.x,p.y,p.z);return regions.push(key)-1},
    quad(a,b,c,d){indices.push(a,b,c,a,c,d)}
  }
  const rings=24*32
  for(let i=0;i<4;i++){
    const path=Array.from({length:rings},(_,j)=>{
      const a=tau*j/rings
      return new Vector3(.05*Math.sin(a),.01*i+.001*(i+1)*Math.sin(24*a),.05*Math.cos(a))
    })
    cord(builder,'whole',path,.00079)
  }
  const g=new BufferGeometry()
  g.setAttribute('position',new BufferAttribute(new Float32Array(positions),3))
  g.setIndex(new BufferAttribute(new Uint32Array(indices),1))
  g.addGroup(0,indices.length,0)
  const mesh=new Mesh(g)
  preparePreview(mesh)
  const camera=new OrthographicCamera(-1,1,1,-1,.01,10)
  camera.userData.studioViewport=true
  function draw(height,lens=camera){
    const renderer={getCurrentViewport:v=>v.set(0,0,height,height)}
    mesh.onBeforeRender(renderer,null,lens,g,mesh.material)
    const result=g.index.array.slice(0,g.drawRange.count)
    mesh.onAfterRender()
    assert.equal(g.drawRange.count,Infinity)
    return result
  }
  return {mesh,g,draw,camera,rings}
}

test('loop choker adapts each arc, preserves crossings and closes all four cords',()=>{
  const {g,draw,rings}=fixture(),full=g.index.array.slice()
  const far=draw(600),middle=draw(2600),close=draw(120000)
  assert.equal(full.length/3,43008)
  assert.ok(far.length<full.length/2&&far.length<middle.length&&middle.length<close.length)
  assert.deepEqual(close,full)
  const edges=new Map(),points=new Set(middle)
  for(let i=0;i<middle.length;i+=3){
    for(let j=0;j<3;j++){
      const a=middle[i+j],b=middle[i+(j+1)%3]
      assert.equal(Math.floor(a/(rings*cordSides)),Math.floor(b/(rings*cordSides)))
      const key=Math.min(a,b)*65536+Math.max(a,b)
      edges.set(key,(edges.get(key)||0)+1)
    }
  }
  for(const n of edges.values())assert.equal(n,2)
  for(let i=0;i<4*rings;i+=8)assert.ok(points.has(i*cordSides))
  assert.deepEqual(g.index.array,full)
})

test('unchanged draws reuse indices, edits remeasure arcs and stills and shadows retain full detail',()=>{
  const {mesh,g,draw,camera}=fixture(),full=g.index.array.slice()
  const far=draw(800),version=g.index.version
  assert.deepEqual(draw(800),far)
  assert.equal(g.index.version,version)
  const p=g.attributes.position
  for(let i=0;i<cordSides;i++)p.setY(3*cordSides+i,.009)
  p.needsUpdate=true
  assert.ok(draw(800).includes(3*cordSides))
  assert.deepEqual(g.index.array,full)
  mesh.onBeforeShadow()
  assert.equal(g.index.version,version)
  assert.equal(g.index.updateRanges.length,0)
  assert.ok(draw(800).length<full.length)
  camera.userData.studioViewport=false
  assert.deepEqual(draw(800),full)
  camera.userData.studioViewport=true
  mesh.material.wireframe=true
  assert.deepEqual(draw(800),full)
})

test('perspective motion preview uses current positions without relying on frustum culling',()=>{
  const {mesh,g,draw}=fixture()
  mesh.frustumCulled=false
  const camera=new PerspectiveCamera(20,1,.01,20)
  camera.position.z=5
  camera.userData.studioViewport=true
  camera.updateMatrixWorld()
  const far=draw(1080,camera)
  const p=g.attributes.position
  for(let i=0;i<p.count;i++)p.setZ(i,p.getZ(i)+4.85)
  p.needsUpdate=true
  assert.ok(draw(1080,camera).length>far.length)
})

test('alternating transmission and color sizes never dirties a stationary choker',()=>{
  const {mesh,g,camera}=fixture()
  const master=g.index,target={samples:4,texture:{generateMipmaps:true}}
  function draw(height,pass){
    const renderer={getRenderTarget:()=>pass,getCurrentViewport:v=>v.set(0,0,height,height)}
    mesh.onBeforeRender(renderer,null,camera,g,mesh.material)
    const index=g.index
    mesh.onAfterRender()
    return index
  }
  const refraction=draw(600,target),color=draw(2600,null)
  assert.notEqual(refraction,color)
  const versions=[refraction.version,color.version]
  for(let i=0;i<8;i++){
    assert.equal(draw(600,target),refraction)
    assert.equal(draw(2600,null),color)
  }
  assert.deepEqual([refraction.version,color.version],versions)
  assert.equal(g.index,master)
  g.addEventListener('dispose',()=>{
    assert.ok(Object.values(g.attributes).includes(refraction))
    assert.ok(Object.values(g.attributes).includes(color))
  })
  g.dispose()
})
