import {test} from 'node:test'
import assert from 'node:assert/strict'
import {MeshBVH} from 'three-mesh-bvh'
import {Ray,Vector3,DoubleSide} from 'three'
import {rig} from '../../scripts/qa/shape.mjs'
import {project,calculate} from '../../src/app/models.js'
import {applyPetiteFit} from '../../src/survey/petite-fit.js'
import {createGarment} from '../../src/clothing/wardrobe.js'
import {createFitted} from '../../src/clothing/fitted.js'

test('moving stocking cap contains individual toes through curl, fan and extension',async()=>{
  const body=await rig(),settings=applyPetiteFit(project('asian')),item=createGarment('stocking')
  item.side='left'
  const garment=createFitted(body,item,{movingToeCap:true})
  const ray=new Ray(),hit={},point=ray.origin
  const directions=[[.25,.37,.75],[-.82,.22,.13],[-.32,-.24,-.70]].map(a=>new Vector3(...a).normalize())
  let uv,indices,neutral
  try{
    for(const digits of [{},{toeCurl:75,indextoeDip:18,bigtoeIp:39},{toeFan:90},{toeLift:88,bigtoeMtp:25},{}]){
      settings.digits.left=digits
      const frame=calculate(body,settings),skin=frame.positions.slice()
      garment.update(frame,item,1/30)
      const geometry=garment.group.children[0].geometry
      uv??=geometry.attributes.uv.array.slice()
      indices??=geometry.index.array.slice()
      assert.deepEqual(geometry.attributes.uv.array,uv)
      assert.deepEqual(geometry.index.array,indices)
      assert.deepEqual(frame.positions,skin)
      assert.ok(garment.positions.every(Number.isFinite)&&garment.strain.every(Number.isFinite))
      if(!Object.keys(digits).length){
        neutral??=garment.positions.slice()
        assert.deepEqual(garment.positions,neutral)
      }else assert.notDeepEqual(garment.positions,neutral)
      const tree=new MeshBVH(geometry,{indirect:true})
      let checked=0,outside=0
      for(let i=0;i<skin.length;i+=3){
        if(body.anchor[i]<=0||body.anchor[i+1]>.095||body.anchor[i+2]<.105||skin[i+1]<.00001)continue
        point.fromArray(skin,i)
        checked++
        // The cuff opening can let a single ray escape. Require a majority.
        let votes=0
        for(const d of directions){
          ray.direction.copy(d)
          if(tree.raycast(ray,DoubleSide).length%2===0)votes++
        }
        if(votes>=2&&tree.closestPointToPoint(point,hit).distance>.00008)outside++
      }
      assert.ok(checked>1700)
      assert.equal(outside,0,JSON.stringify(digits))
    }
  }finally{garment.dispose()}
})
