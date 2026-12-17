import test from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {footThumbnailCamera} from '../../src/app/foot-thumbnail.js'

test('card framing follows a curled forefoot and ignores the opposite foot and leg',()=>{
  const anchor=[.12,.02,.1, .17,.025,.13, .13,.01,.19, .15,.03,.185, -.14,.02,.12, .1,.5,.12]
  const posed=[.12,.02,.1, .17,.025,.13, .13,.01,.245, .15,-.01,.064, -.17,.014,.21, .06,.48,-.15]
  const camera=footThumbnailCamera(anchor,posed,'left')
  for(let i=0;i<4;i++){
    const {x,y,z}=new Vector3().fromArray(posed,i*3).project(camera)
    assert.ok(Math.max(Math.abs(x),Math.abs(y),Math.abs(z))<1)
  }
  const single=footThumbnailCamera(anchor.slice(0,12),posed.slice(0,12),'left')
  assert.deepEqual(single.position,camera.position)
  assert.deepEqual(single.projectionMatrix,camera.projectionMatrix)
})

test('left and right cards mirror the same shape at the same scale',()=>{
  const left=[.12,.02,.1, .17,.025,.13, .13,.01,.19, .15,.03,.185]
  const right=left.map((v,k)=>k%3===0?-v:v)
  const a=footThumbnailCamera(left,left,'left'),b=footThumbnailCamera(right,right,'right')
  for(let k=0;k<left.length;k+=3){
    const p=new Vector3().fromArray(left,k).project(a)
    const q=new Vector3().fromArray(right,k).project(b)
    assert.ok(Math.abs(p.x+q.x)<1e-8&&Math.abs(p.y-q.y)<1e-8)
  }
})
