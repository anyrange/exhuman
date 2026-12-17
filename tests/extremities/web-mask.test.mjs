import test from 'node:test'
import assert from 'node:assert/strict'
import {createFootDetail,sourceFootDetail} from '../../src/extremities/foot-detail.js'

// An upward-facing triangle sampled through the outer web in bind space.
// The mirrored foot uses the opposite winding to keep the same normal.
function relief(y,sign,active=true,opposite=false){
  const x=.197*sign,z=.130
  const anchor=Float32Array.of(x,y,z,x,active?y:y+.002,z+.001,x+.001*sign,y,z)
  const body={anchor,triangles:sign>0?[0,1,2]:[0,2,1]}
  const attributes=Object.fromEntries(['footField','footVein','footRelief','footStyle'].map(k=>[k,{array:new Float32Array(12)}]))
  const side=sign>0?'left':'right'
  const settings={[side]:{...sourceFootDetail[side],bone:0,muscle:0,achilles:0,outerSweep:active?120:0,toeExtensors:active?100:0,tendon:130}}
  const other=sign>0?'right':'left'
  if(opposite)settings[other]={...sourceFootDetail[other],toeExtensors:100}
  const layer=createFootDetail({body,mesh:{geometry:{attributes}},settings})
  const positions=anchor.slice()
  layer.update({positions})
  layer.dispose()
  return positions[1]-anchor[1]
}

test('outer ridge and extensor relief fade into the fifth web on either foot',()=>{
  for(const sign of [1,-1]){
    const web=relief(.014,sign),transition=relief(.018,sign),dorsal=relief(.022,sign)
    assert.ok(Math.abs(web)<1e-7)
    assert.ok(transition>web&&transition<dorsal)
    assert.ok(dorsal>.0001)
  }
})

test('a unilateral extensor edit leaves the opposite web exactly unchanged',()=>{
  for(const sign of [1,-1]){
    const legacy=relief(.027,sign,false)
    assert.ok(legacy>0)
    assert.equal(relief(.027,sign,false,true),legacy)
  }
})
