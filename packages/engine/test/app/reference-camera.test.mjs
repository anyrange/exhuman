import {test} from 'node:test'
import assert from 'node:assert/strict'
import {cameraDefaults,registration,validateReference,registerFace,referenceSlots} from '../../src/app/reference-data.ts'
const settings={...cameraDefaults,frame:1.6,pivot:.8}
const close=(a,b)=>assert(Math.abs(a-b)<1e-7,a+' != '+b)
test('image registration ignores margins and validates project camera data',()=>{
  const r=registration({x:0,y:.1},{x:.2,y:.9},1.6)
  close(r.height,2);close(r.x,-.4);close(r.y,-.2)
  const item={...r,name:'image',flip:false,camera:settings}
  validateReference(item)
  assert.throws(()=>validateReference({...item,camera:{...settings,roll:Infinity}}))
  assert.throws(()=>registration({x:0,y:.8},{x:0,y:.1},1.6))
})
test('face registration centres the selected eye line and scales to the projected chin',()=>{
  const eye={x:-.17,y:-.08},chin={x:-.1,y:.32}
  const projected={x:-.061,y:.013},base={y:-.099}
  const r=registerFace(eye,chin,projected,base)
  close(r.height,.28)
  close(r.x+eye.x*r.height,projected.x)
  close(r.y-eye.y*r.height,projected.y)
  close(r.y-chin.y*r.height,base.y)
  assert.throws(()=>registerFace(chin,eye,projected,base))
  const item={...r,flip:true,name:'profile'}
  validateReference(item)
  assert.throws(()=>validateReference({...item,rotation:182}))
  assert.equal(new Set(referenceSlots).size,6)
})
