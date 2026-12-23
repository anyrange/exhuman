import test from 'node:test'
import assert from 'node:assert/strict'
import {BufferGeometry,BufferAttribute,Matrix4} from 'three'
import {MeshBVH} from 'three-mesh-bvh'
import {head,rest,data} from '../support/measure.mjs'
import {registerSkull} from '../../src/head/tissue/skull.ts'
import {HEAD} from '../../src/head/archive.ts'
import {skipWithoutAddon} from '../support/assets.mjs'

const faces=[]
for(let i=0;i<data.triangles.length;i+=3){
  const tri=data.triangles.subarray(i,i+3)
  if(tri.every(i=>i<HEAD))faces.push(...tri)
}
function geometry(p,t){
  const g=new BufferGeometry()
  g.setAttribute('position',new BufferAttribute(p,3))
  g.setIndex(new BufferAttribute(t,1))
  g.boundsTree=new MeshBVH(g,{indirect:true})
  return g
}

for(const preset of ['neutral',...Object.keys(head.nativePresets)]){
  test('registered atlas clears skin on '+preset,{skip:skipWithoutAddon('anatomy/atlas.json')},()=>{
    const face=head.apply(rest,{preset}).head
    const restPose=new Float32Array([...face.anchor,...face.teeth,...face.eyeLeft,...face.eyeRight])
    const before=restPose.slice()
    const {front,depth,bones,eyes}=registerSkull(restPose,data.triangles)
    assert.deepEqual(before,restPose)
    const mm=restPose.map((v,i)=>v*1000-(i%3===1?1600:0))
    const skin=geometry(mm.subarray(0,3*HEAD),new Uint16Array(faces))
    // Keep the skull fixed while the native blink moves the actual globe.
    const blink=head.apply(rest,{preset,expression:{blink:1,orbitalSqueezeL:1,orbitalSqueezeR:1},tissue:true}).head
    const orbits=[face,blink].flatMap(pose=>['eyeLeft','eyeRight'].map(key=>geometry(
      pose[key].map((v,i)=>v*1000-(i%3===1?1600:0)),pose.layout[key])))
    const closed=geometry(blink.anchor.map((v,i)=>v*1000-(i%3===1?1600:0)),new Uint16Array(faces))
    assert.ok(eyes.every(eye=>!eye.estimated))
    for(const [name,{positions,triangles}] of Object.entries(bones)){
      assert.ok(positions.every(Number.isFinite))
      const bone=geometry(positions,triangles)
      assert.equal(skin.boundsTree.intersectsGeometry(bone,new Matrix4()),false,name)
      assert.equal(closed.boundsTree.intersectsGeometry(bone,new Matrix4()),false,name+' on blink')
      for(const orbit of orbits)
        assert.equal(orbit.boundsTree.intersectsGeometry(bone,new Matrix4()),false,name+' near eye')
      if(name==='frontal'){
        // A genuine test must detect a deliberately introduced crossing.
        assert.equal(skin.boundsTree.intersectsGeometry(bone,new Matrix4().makeTranslation(0,0,8)),true)
      }
    }
    for(const id of [16044,15850,5117,2046,5120,2049,2949]){
      const xyz=mm.subarray(id*3,id*3+3)
      const d=depth(...xyz)
      assert.ok(d>=2&&d<=12,id+' anterior support '+d)
      const [x,y,z]=xyz,slope=[]
      const h=front(x,y,slope)
      assert.equal(d,z-h)
      const eps=.00001
      assert.ok(Math.abs(slope[0]-(front(x+eps,y)-h)/eps)<.001)
      assert.ok(Math.abs(slope[1]-(front(x,y+eps)-h)/eps)<.001)
      assert.equal(depth(x,y,h-1),null)
      assert.equal(depth(x,y,h+30),null)
    }
    // The supraorbital silhouette passes over the globe in these two
    // heads. A direct cast at the eyelid fold sees the posterior wall.
    // The bearing surface must resume immediately above the gap.
    if(['lena','noa'].includes(preset)){
      for(const [i,id] of [5003,1932].entries()){
        const [x,y,z]=mm.subarray(id*3,id*3+3)
        assert.ok(Math.hypot(x-eyes[i].x,y-eyes[i].y)<eyes[i].r)
        assert.ok(front(x,y)<eyes[i].z)
        assert.equal(depth(x,y,z),null)
        const lip=depth(x,y+3,z)
        assert.ok(lip>=2&&lip<=12)
      }
    }
    assert.equal(front(600,500),null)
    assert.equal(Object.keys(bones).length,13)
  })
}
