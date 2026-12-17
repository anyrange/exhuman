import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {rig} from '../../scripts/qa/shape.mjs'
import {createGarment} from '../../src/clothing/wardrobe.js'
import {buildShell,shellSettings} from '../../src/clothing/fitted-shell.js'
import {MAX_DAMAGE_MARKS,normalizeDamageBake} from '../../src/clothing/damage-record.js'
import {damageRun,growDamage,pickDamage,projectDamage,repairDamage,tearValue} from '../../src/clothing/knit-damage.js'

// Five columns, split render seam down the middle. Optional parallel sheet
// tests that spatial proximity does not punch through disconnected stitches.
function strip(layers=[0]){
  const ref=[],baseVertex=[],restFaces=[],uv=[],h=[]
  for(const z of layers){
    const start=h.length
    for(let y=0;y<9;y++)for(let x=0;x<5;x++){
      ref.push(.09+x*.005,.28+y*.005,z)
      uv.push(x*.005,y*.005)
      h.push(.28+y*.005)
    }
    for(let y=0;y<8;y++)for(let x=0;x<4;x++){
      const a=start+y*5+x,b=a+1,c=a+5,d=c+1
      restFaces.push(a,b,d,a,d,c)
    }
  }
  const count=h.length
  for(let i=0;i<count;i++)baseVertex.push(i)
  for(let j=0;j<restFaces.length;j+=3){
    if(restFaces[j]%5!==2)continue
    for(let k=j;k<j+3;k++)if(restFaces[k]%5===2){
      baseVertex.push(restFaces[k])
      restFaces[k]=baseVertex.length-1
    }
  }
  return {keys:['leg'],ref,count,restFaces,baseVertex,h,part:new Uint8Array(count),attrs:{uv},
    settings:{edge:.343,width:.025},geometry:{groups:[{start:0,count:restFaces.length,materialIndex:0}]}}
}
const handle={index:22,center:new Vector3(.1,.3,0),region:'leg',sign:1}
const checked=marks=>normalizeDamageBake({version:1,chart:1,generator:1,marks}).marks
const sample=(run,index=22)=>tearValue(run,.1,.3,0,index)

test('damage walks across duplicate seams, protects the cuff and stays on one sheet',()=>{
  const shell=strip([0,.003])
  const marks=growDamage(shell,[],handle)
  assert.deepEqual(checked(marks),marks)
  const {runs:[run],inactive}=projectDamage(shell,marks)
  assert.deepEqual(inactive,[])
  assert.equal(sample(run),1)
  assert.ok(run.vertices.has(21)&&run.vertices.has(23))
  assert.ok([...run.vertices].every(i=>i<40))
  assert.equal(sample(run,22+45),0)
  assert.equal(tearValue(run,-.1,.3,0),0)
  assert.equal(growDamage(shell,marks,{...handle,region:'band'}),marks)
  assert.equal(projectDamage(shell,marks).runs[0],run)
})

test('unsupported, rotated and ambiguous anchors stay inactive until the fit supports them again',()=>{
  const marks=growDamage(strip(),[],handle),saved=structuredClone(marks)
  for(const shell of [strip([.0021]),strip([0,.001]),strip([-.003,.003])]){
    assert.deepEqual(projectDamage(shell,marks),{runs:[],inactive:[1]})
  }
  assert.equal(projectDamage(strip([.001]),marks).runs.length,1)
  for(const changed of [{side:'r'},{region:'toe'},{normal:[0,0,-1]},{point:[.1,.321,0]}]){
    assert.deepEqual(projectDamage(strip(),[{...marks[0],...changed}]).inactive,[1])
  }
  assert.equal(projectDamage(strip(),marks).runs.length,1)
  assert.deepEqual(marks,saved)
})

test('staged release and full rupture preserve a deterministic seed, frame and coverage',()=>{
  const shell=strip(),early=growDamage(shell,[],handle,.3)
  const late=growDamage(shell,early,handle,.8)
  const [a]=early.map(damageRun),[b]=late.map(damageRun)
  assert.equal(a.kind,'run')
  assert.ok(sample(a)>0&&sample(b)>sample(a)&&sample(b)<.42)
  assert.equal(growDamage(shell,late,handle,.2),late)
  const opened=growDamage(shell,late,handle)
  assert.deepEqual(opened,growDamage(shell,[],handle))
  assert.deepEqual(opened,[{...early[0],kind:'opening',progress:1}])
  const enlarged=growDamage(shell,opened,{...handle,index:21,center:new Vector3(.095,.3,0)})
  assert.equal(enlarged.length,1)
  assert.equal(enlarged[0].id,opened[0].id)
  assert.equal(enlarged[0].seed,opened[0].seed)
  assert.ok(enlarged[0].width>opened[0].width&&enlarged[0].length>opened[0].length)
  const fields=[a,b,damageRun(opened[0]),damageRun(enlarged[0])]
  for(let x=0;x<35;x++)for(let y=0;y<140;y++){
    const coverage=fields.map(run=>tearValue(run,.1+x*.001,.3+y*.001,0))
    for(let i=1;i<fields.length;i++)assert.ok(coverage[i]>=coverage[i-1])
  }
})

test('orientation follows the material grain, and the rim grows toward a sideways pull',()=>{
  const shell=strip()
  for(let i=0;i<shell.count;i++)shell.attrs.uv[2*i+1]=shell.ref[3*i]
  const [mark]=growDamage(shell,[],handle)
  const run=damageRun(mark)
  assert.ok(run.tangent.x>.99)
  assert.ok(tearValue(run,.121,.3,0)>.9)
  assert.ok(tearValue(run,.1,.321,0)<.01)
  const [wider]=growDamage(shell,[mark],{...handle,index:2,center:new Vector3(.1,.28,0)})
  assert.ok(tearValue(damageRun(wider),.1,.28,0)>.8)
  assert.ok(wider.width>mark.width+.0126)
})

test('overlap picks the nearest ID with stable ties, repair preserves the other opening',()=>{
  const shell=strip(),[mark]=growDamage(shell,[],handle)
  const marks=[{...mark,id:7},mark,{...mark,id:5,point:[.105,.3,0]}]
  const {runs}=projectDamage(shell,marks)
  assert.equal(pickDamage(runs,handle),1)
  assert.equal(pickDamage(runs,{...handle,center:new Vector3(.105,.3,0),index:23}),5)
  assert.equal(pickDamage(runs,{...handle,sign:-1}),null)
  assert.equal(repairDamage(marks,null),marks)
  const kept=repairDamage(marks,1)
  assert.deepEqual(kept,[marks[0],marks[2]])
  assert.equal(sample(projectDamage(shell,kept).runs[0]),1)
  assert.equal(marks.length,3)
})

test('at the mark limit a new tear cannot displace old or inactive records',()=>{
  const shell=strip(),[mark]=growDamage(shell,[],handle)
  const full=Array.from({length:MAX_DAMAGE_MARKS},(_,i)=>({...mark,id:i+1,region:'toe'}))
  assert.equal(growDamage(shell,full,handle),full)
  assert.equal(growDamage(shell,full.slice(1),handle).at(-1).id,MAX_DAMAGE_MARKS+1)
  const sparse=growDamage(shell,[{...full[0],id:Number.MAX_SAFE_INTEGER}],handle)
  assert.deepEqual(sparse.map(m=>m.id),[1,Number.MAX_SAFE_INTEGER])
})

test('fitted shells support sub-triangle marks on both legs, heels and toes after reloading',async()=>{
  const body=await rig(),settings=shellSettings(createGarment('stocking'))
  const shell=buildShell(body,null,settings),refit=buildShell(body,null,settings)
  try{
    const {ref,geometry,baseVertex,restFaces,keys}=shell
    let marks=[]
    for(const region of ['leg','heel','toe'])for(const sign of [-1,1]){
      const group=geometry.groups[keys.indexOf(region)]
      let hit
      for(let j=group.start;j<group.start+group.count;j+=3){
        const ids=restFaces.slice(j,j+3).map(i=>baseVertex[i])
        if(ids.some(i=>ref[3*i]*sign<=0||keys[shell.part[i]]!==region))continue
        const center=new Vector3()
        for(const i of ids)center.add(new Vector3().fromArray(ref,3*i))
        center.multiplyScalar(1/3)
        hit={center,index:ids[0],sign,region}
        break
      }
      const next=growDamage(shell,marks,hit)
      assert.equal(next.length,marks.length+1,region)
      assert.deepEqual(next.at(-1).point,hit.center.toArray())
      marks=next
    }
    const {runs,inactive}=projectDamage(refit,checked(marks))
    assert.deepEqual(inactive,[])
    assert.equal(runs.length,6)
    for(const run of runs){
      assert.equal(tearValue(run,...run.center.toArray()),1)
      assert.ok([...run.vertices].every(i=>refit.keys[refit.part[i]]===run.region))
    }
  }finally{shell.geometry.dispose();refit.geometry.dispose()}
})
