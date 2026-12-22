import test from 'node:test'
import assert from 'node:assert/strict'
import {accessoryFormat,accessoryPackage,parseAccessories} from '../../src/content/accessories.ts'
import {includedAccessories} from '../../src/clothing/definitions.ts'
import {createGarment,normalizeWardrobe} from '../../src/clothing/wardrobe.ts'

function fixture(){
  return {format:accessoryFormat,id:'sample',version:1,title:'Sample',designs:[
    {id:'orbit',name:'Orbit',side:'both',digit:'ring',
      fit:{thickness:1.9,roundness:94,height:40,clearance:.24,scale:101,turn:17},
      finish:{color:'#e2ab81',metalness:.87,roughness:.24},
      bands:[{y:0,width:16}],paths:[{points:[[-36,0],[0,26],[36,0],[0,-26]],closed:true,width:6}]}
  ]}
}

test('a new accessory starts with the same silver tint as the included collection',()=>{
  const item=createGarment('accessory')
  assert.equal(item.regions.whole.material.color,'#edece9')
  for(const design of includedAccessories.designs)
    assert.equal(design.finish.color,item.regions.whole.material.color)
})

test('untrusted packages cannot add executable fields, invalid shapes or excessive mesh work',()=>{
  for(const change of [
    d=>d.script='untrusted',d=>d.paths[0].points[1]=[-36,0],d=>d.digit='constructor',
    d=>d.fit.roundness=101,d=>d.finish.color='url(unsupported)',d=>d.bands[0].width=0,
    d=>d.paths[0].points[0][0]=Infinity,d=>d.bands=Array(8).fill({y:0,width:2}),
    d=>d.paths=Array(16).fill({points:[[-260,0],[260,0]],width:3})
  ]){
    const doc=fixture()
    change(doc.designs[0])
    assert.throws(()=>accessoryPackage(doc),/Invalid accessory/)
    const {id:packageId,version,designs:[design]}=doc
    assert.throws(()=>createGarment('accessory',{accessory:{packageId,version,design}}),/Invalid accessory/)
  }
  const doc=fixture()
  doc.designs.push(doc.designs[0])
  assert.throws(()=>accessoryPackage(doc),/Duplicate design/)
  assert.throws(()=>parseAccessories(' '.repeat(131073)),/128 KB/)
  assert.throws(()=>normalizeWardrobe({version:1,items:[{id:'empty',type:'accessory'}]}),/Invalid accessory/)
})
