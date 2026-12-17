import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three'
import {sampleBust,isolateHair,bustFit,mannequinYaw} from '../../src/hair-studio/key.js'
import {mannequin} from '../../src/hair-studio/mannequin.js'

function fit({hideJaw=false,tail=false,crest=0,side=false,magenta=false,units=.001,shift=[0,0,0],yaw=0,crop=false}={}){
  const group=mannequin(new T.MeshBasicMaterial({color:magenta?0xff00ff:0x00ff00}))
  function hair(x,y,z,rx,ry,rz){
    const patch=new T.Mesh(new T.SphereGeometry(1,18,16),new T.MeshBasicMaterial({color:0x331818}))
    patch.position.set(x,y,z)
    patch.scale.set(rx,ry,rz)
    group.add(patch)
  }
  hair(0,460,0,90,110,115)
  if(crest)hair(-22,543+crest/2,-32,40,27+crest/2,40)
  if(tail)hair(0,10,-81,28,238,28)
  if(side)hair(135,201,-96,41,211,56)
  group.scale.setScalar(units);group.position.fromArray(shift);group.rotation.y=yaw
  const samples=sampleBust(group),clean=isolateHair(samples,magenta?'magenta':'lime')
  if(crop)for(let i=0;i<clean.mask.length;i++)if(samples.points[3*samples.indices[3*i]+1]<.25)clean.mask[i]=0
  if(hideJaw)for(let i=0;i<clean.mask.length;i++){
    const y=samples.points[3*samples.indices[3*i]+1]
    if(y>.18&&y<.4)clean.mask[i]=0
  }
  return {...bustFit(samples,clean),turn:mannequinYaw(samples,clean)}
}

test('keyed shoulder width and chin estimate the height above the crown in scene units',()=>{
  const plain=fit(),high=fit({crest:45})
  assert.equal(high.scale,plain.scale)
  assert.ok(Math.abs(high.y-plain.y-45)<3)
  for(const opts of [{side:true},{tail:true},{magenta:true,units:10,shift:[260,-480,150]}]){
    const moved=fit({crest:45,...opts})
    assert.ok(Math.abs(moved.y-high.y)<2)
  }
})
test('a cropped bust or a hidden chin cannot supply a height anchor',()=>{
  for(const opts of [{crop:true},{hideJaw:true},{crop:true,yaw:Math.PI/2},{hideJaw:true,yaw:Math.PI}]){
    const result=fit({crest:45,...opts})
    assert.equal(result.y??0,0)
    assert.equal(result.turn,0)
  }
})
test('local mannequin orientation follows visible skin landmarks under either key',()=>{
  for(const yaw of [0,Math.PI/2,-Math.PI/2,Math.PI]){
    const {turn}=fit({crest:45,yaw,magenta:true,units:1,shift:[12,40,-130]})
    assert.ok(Math.abs(Math.cos(turn+yaw)-1)<1e-8)
  }
})

test('border cleanup keeps clear and detached locks under both keys',()=>{
 for(const key of ['lime','magenta']){
   const raw=[0,1,2,1,3,4,2,5,6,7,8,9]
   const colors=[[0,1,0],[.50,.60,.49],[.12,.11,.12],[.50,.60,.49]]
   for(let i=0;i<250;i++){
      raw.push(2,10+i,11+i)
      colors.push([.12,.11,.12])
   }
   const sm={points:new Float32Array(264*3),indices:new Uint32Array(raw),colors:new Float32Array(colors.map(([r,g,b])=>key==='lime'?[r,g,b]:[g,r,g]).flat())}
   assert.deepEqual([...isolateHair(sm,key,.24).mask.slice(0,4)],[1,1,0,0])
 }
})

test('a loose color key warns about leftover skin without overriding the chosen threshold',()=>{
  const samples={points:new Float32Array(15),indices:Uint32Array.of(0,1,2,1,2,3,2,3,4),
    colors:Float32Array.of(0,1,0,.1,.37,.1,.1,.1,.1)}
  const normal=isolateHair(samples,'lime'),loose=isolateHair(samples,'lime',.65)
  assert.equal(normal.warning,'')
  assert.match(loose.warning,/mannequin/)
  assert.equal(loose.error,'')
  assert.deepEqual([...loose.mask],[1,0,0])
})
