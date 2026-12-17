import test from 'node:test'
import assert from 'node:assert/strict'
import {Matrix4,Vector3} from 'three'
import {createLockField} from '../../src/hair-studio/locks/field.js'

// Oversize so in-plane motion does not even change the silhouette.
function panel(z,id){
  return {id,positions:Float32Array.of(-.42,.74,z,.42,.74,z,.42,1.8,z,-.42,1.8,z),
    index:Uint16Array.of(0,1,2,0,2,3)}
}
function translate(surface,dx,dy=0,dz=0){
  const p=surface.positions
  for(let i=0;i<p.length;i+=3){
    p[i]+=dx;p[i+1]+=dy;p[i+2]+=dz
  }
  return surface
}
function check(field,point,kind,expected=[0,0,0]){
  const out=Float32Array.of(500,100,100,100,500)
  assert.equal(field.motion(...point,out,1),kind)
  assert.equal(out[0],500);assert.equal(out[4],500)
  for(let i=0;i<3;i++){
    assert.ok(Math.abs(out[i+1]-expected[i])<2e-6,'axis '+i+' got '+out[i+1]+', expected '+expected[i])
  }
  return out
}

test('a sliding panel has tangential motion even when every geometry byte is identical',()=>{
  const update=createLockField(),surface=panel(.055),p=[.0178,1.352,.062]
  const first=update([surface]),bytes=first.support(),gap=first.gap(...p)
  assert.equal(first.moving,false)
  check(first,p,false)
  const slide=update([translate(surface,.023,-.016)])
  assert.equal(slide.moving,true)
  assert.equal(slide.unchanged,true)
  assert.equal(slide.gap(...p),gap)
  assert.deepEqual(slide.support(),bytes)
  check(slide,p,1,[.023,-.016,0])
  check(slide,p,1,[.023,-.016,0])
  const held=update([structuredClone(surface)])
  assert.equal(held.moving,false)
  assert.equal(held.unchanged,true)
  check(held,p,1)
})

test('deforming triangles track the same barycentric point through a changing head transform',()=>{
  const update=createLockField()
  const layer={positions:Float32Array.of(-.21,1.16,.04,.21,1.16,.08,-.21,1.51,.02),
    index:Uint32Array.of(0,1,2)}
  function materialPoint(matrix){
    const result=new Vector3()
    for(const [i,w] of [.23,.35,.42].entries()){
      result.addScaledVector(new Vector3().fromArray(layer.positions,3*i),w)
    }
    return result.applyMatrix4(matrix)
  }
  const inverse=new Matrix4().makeRotationY(-.08),start=materialPoint(inverse)
  update([layer],inverse)
  layer.positions[3]+=.035
  layer.positions[4]+=.012
  layer.positions[8]+=.025
  inverse.makeRotationY(.13).setPosition(.014,-.01,.013)
  const next=materialPoint(inverse),delta=next.clone().sub(start)
  const field=update([layer],inverse)
  check(field,next.toArray(),1,delta.toArray())
  assert.equal(field.moving,true)
})

test('rigid world translation shared by head and clothing contributes no drag',()=>{
  const update=createLockField(),body=panel(-.06),cloth=panel(.05)
  update([body,cloth])
  const inverse=new Matrix4().makeTranslation(-.15,.084,-.031)
  const field=update([translate(body,.15,-.084,.031),translate(cloth,.15,-.084,.031)],inverse)
  assert.equal(field.moving,false)
  check(field,[.075,1.38,.06],2)
  check(field,[-.075,1.38,-.067],1)
})

test('front and back follow separate owners and a moving hidden layer cannot wake the exterior',()=>{
  const update=createLockField(),back=panel(-.05),front=panel(.065),inside=panel(.003)
  const layers=[back,inside,front]
  update(layers)
  translate(inside,.04)
  const hidden=update(layers)
  assert.equal(hidden.moving,false)
  const field=update([translate(back,-.012),translate(inside,.01),translate(front,.018,.006)])
  check(field,[.012,1.41,.068],2,[.018,.006,0])
  check(field,[.012,1.41,-.053],1,[-.012,0,0])
  assert.equal(field.unchanged,true)
  assert.equal(field.moving,true)
})

test('in-place topology changes cancel only the affected correspondence, including same-sized reindexing',()=>{
  const update=createLockField(),body=panel(-.05),cloth=panel(.06,'sweater')
  const p=[.012,1.3,.065]
  update([body,cloth])
  cloth.index.set([1,2,0,0,2,3])
  const swapped=update([translate(body,.018),translate(cloth,-.012)])
  check(swapped,p,false)
  check(swapped,[.012,1.3,-.06],1,[.018,0,0])
  const resumed=update([body,structuredClone(translate(cloth,-.011))])
  check(resumed,p,2,[-.011,0,0])
  cloth.id='jacket'
  check(update([body,translate(cloth,.014)]),p,false)
  cloth.positions=Float32Array.of(...cloth.positions,1,2,3)
  check(update([body,translate(cloth,.015)]),p,false)
  check(update([body,translate(cloth,.021)]),p,2,[.021,0,0])
  check(update([body,translate(cloth,.018),panel(.01)]),p,false)
})

test('vertex-only seams retain motion at a projected silhouette without leaking into empty space',()=>{
  const update=createLockField()
  const vertex={positions:Float32Array.of(.043,1.43,.031),index:new Uint16Array()}
  update([vertex])
  const field=update([translate(vertex,.017,.01,.006)])
  check(field,[.071,1.44,.037],1,[.017,.01,.006])
  for(const p of [[.12,1.44,.037],[.06,1.44,.18],[.06,1.61,.037],[-1,1.44,.037]])check(field,p,false)
  const removed=update([])
  assert.equal(removed.moving,false)
  check(removed,[.06,1.44,.037],false)
})

test('a moving seam next to a projected center wins over a more distant stationary torso',()=>{
  const update=createLockField(),body=panel(.01)
  const seam={positions:Float32Array.of(.046,1.44,.044),index:new Uint16Array()}
  update([body,seam])
  const field=update([body,translate(seam,.014)])
  check(field,[.07,1.44,.044],2,[.014,0,0])
  check(field,[.07,1.44,.014],1)
  check(field,[.13,1.44,.014],1)
})

test('reset and priming on the previous shared key reproduce the continuous stream exactly',()=>{
  const update=createLockField(),a=[panel(-.08),panel(.07)]
  const b=structuredClone(a)
  translate(b[0],-.008);translate(b[1],.024,-.013,.007)
  const prior=new Matrix4().makeRotationY(.11),current=new Matrix4().makeRotationY(-.17)
  const point=[-.03,1.32,.081]
  const capture=field=>{
    const delta=new Float32Array(3)
    const kind=field.motion(...point,delta)
    const projected=Float32Array.from(point)
    field.project(projected,0)
    return {delta,kind,projected,moving:field.moving,unchanged:field.unchanged,bytes:field.support(),gap:field.gap(...point)}
  }
  update(a,prior)
  const expected=capture(update(b,current))
  assert.equal(expected.kind,2)
  assert.equal(expected.moving,true)
  update([panel(.09)])
  update.reset()
  const primed=update(structuredClone(a),prior)
  assert.equal(primed.unchanged,false)
  assert.equal(primed.moving,false)
  check(primed,point,false)
  assert.deepEqual(capture(update(structuredClone(b),current)),expected)
})
