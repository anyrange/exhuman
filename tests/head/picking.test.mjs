import assert from 'node:assert/strict'
import test from 'node:test'
import {Ray,Vector3} from 'three'
import {head,rest} from '../../scripts/precision/measure.mjs'
import {LIDS} from '../../src/head/archive.js'

const picker=await head.enablePicking()
const neutral=head.apply(rest,{})
const open=head.apply(rest,{preset:'lena',expression:{jawOpen:1}})
const front=(x,y)=>new Ray(new Vector3(x,y,.5),new Vector3(0,0,-1))

test('surface vertices use centimetres while the point and distance are in world metres',()=>{
  const shift=new Vector3(.2,-.15,.05)
  const ray=front(0,1.6)
  ray.origin.add(shift)
  const original=ray.clone(),hit=picker.query(neutral,ray,shift)
  assert.ok(ray.equals(original))
  assert.equal(picker.surface.length,3*LIDS)
  assert.equal(hit.id,15352)
  assert.equal(hit.face,true)
  assert.ok(hit.point.distanceTo(new Vector3(0,1.600005493,.124923182).add(shift))<1e-8)
  assert.ok(hit.normal.distanceTo(new Vector3(-.00002146,.58060503,.81418538))<1e-6)
  assert.equal(hit.distance,ray.origin.distanceTo(hit.point))
  const vertex=new Vector3().fromArray(picker.surface,3*hit.id)
  assert.ok(vertex.distanceTo(hit.point.clone().sub(shift).multiplyScalar(100))<1e-9)
  assert.equal(picker.query(neutral,front(.15,1.6)),null)
})

test('eye and tooth hits block skin selection and refit with a new expression',()=>{
  for(const [model,x,y,id] of [[neutral,.023,1.608,28336],[neutral,-.037,1.605,29447],[open,-.01497,1.53148,25271]]){
    const hit=picker.query(model,front(x,y))
    assert.equal(hit.id,id)
    assert.equal(hit.face,false)
    assert.equal(hit.normal.lengthSq(),0)
  }
  const mouth=front(.0182,1.526)
  assert.equal(picker.query(open,mouth).id,27312)
  assert.equal(picker.query(neutral,mouth).id,7033)
  assert.equal(picker.query(open,front(-.088595,1.601239)).id,1093)
})

test('a rejected fit does not poison subsequent queries on a valid model',()=>{
  assert.throws(()=>picker.update(rest),/fitted head/)
  const positions=neutral.positions.slice()
  positions[0]=NaN
  assert.throws(()=>picker.update({...neutral,positions}),/non-finite/)
  assert.equal(picker.query(neutral,front(0,1.6)).id,15352)
  assert.ok(picker.surface.every(Number.isFinite))
})
