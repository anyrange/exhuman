import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {jacketBuilder} from '../../src/clothing/jacket-builder.js'
import {grid,settle} from '../../src/clothing/sand-finish.js'

test('a sewn edge settles once, averages both folds and keeps its two UVs',()=>{
  const b=jacketBuilder({})
  const left=grid(b,'left',3,4,(u,v)=>new Vector3((u-1)*.06,v*.08,0))
  const right=grid(b,'right',3,4,(u,v)=>new Vector3(u*.06,v*.08,0))
  left.fold=()=>1
  right.fold=()=>3
  let contacts=0
  const plane={dx:0,dy:0,nx:0,ny:0,nz:1,closest(x,y,z){contacts++;this.dz=z;return true}}
  settle(b,[left,right],plane,.004)
  assert.equal(contacts,7*5*3)
  const {positions,uv,indices,groups}=b.finish()
  for(let j=0;j<5;j++){
    const a=left[j][3].id,c=right[j][0].id
    assert.notEqual(uv[a*2],uv[c*2])
    assert.deepEqual(positions.slice(a*3,a*3+3),positions.slice(c*3,c*3+3))
    assert.equal(positions[a*3+2],Math.fround(.006))
  }
  assert.deepEqual(groups,[{name:'left',start:0,count:72},{name:'right',start:72,count:72}])
  assert.deepEqual([...indices.slice(72,78)],[20,21,25,20,25,24])
})
