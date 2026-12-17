import test from 'node:test'
import assert from 'node:assert/strict'
import {rig} from '../../scripts/qa/shape.mjs'
import {project,calculate} from '../../src/app/models.js'
import {applyPetiteFit} from '../../src/survey/petite-fit.js'
import {createTailored} from '../../src/clothing/tailored.js'
import {createGarment} from '../../src/clothing/wardrobe.js'
import {bodyColliders} from '../../src/clothing/cloth-contact.js'
import {waistHeight} from '../../src/clothing/pattern-fit.js'

const body=await rig()
function fit(size,offset=14){
  const state=applyPetiteFit(project('asian'))
  const shape=state.detail.breasts
  shape.left.size=shape.right.size=size
  const model=calculate(body,state),item=createGarment('sweater')
  item.regions.whole.fit.offset=offset
  const piece=createTailored(body,item)
  piece.update(model,item,0)
  const g=piece.group.children[0].geometry,p=piece.positions,waist=waistHeight(model)
  const tree=bodyColliders(body,model)[0].tree
  const gaps=[],bridge=[]
  const {start,count}=g.groups[0]
  for(const v of new Set(g.index.array.subarray(start,start+count))){
    const i=v*3,x=Math.abs(p[i]),y=p[i+1]-waist,z=p[i+2]
    if(z<.09||y<.103||y>.197||x>.12)continue
    assert.ok(tree.closest(p[i],p[i+1],z,.18,null))
    const gap=1000*(tree.dx*tree.nx+tree.dy*tree.ny+tree.dz*tree.nz)
    if(x>.04)gaps.push(gap)
    if(x<.02)bridge.push(gap)
  }
  piece.dispose()
  const median=a=>a.sort((a,b)=>a-b)[Math.floor(a.length/2)]
  assert.ok(gaps.length>100&&bridge.length>20)
  return {median:median(gaps),center:median(bridge)}
}
test('the default knit leaves room over both sides and spans the sternum across the size range',()=>{
  for(const size of [0,45,-30]){
    const {median,center}=fit(size)
    assert.ok(median>5&&median<21,'size '+size+' median clearance '+median+' mm')
    assert.ok(center>median,'knit should bridge the inner curve')
  }
})
test('clearance changes the front cut even when the fitted chest is large',()=>{
  const narrow=fit(45,6),wide=fit(45,20)
  assert.ok(wide.median-narrow.median>6,'clearance slider has no effect on the front')
})

test('a drape from the rectangular block cannot be applied to a recut front with the same indices',async()=>{
  const {cutKey,drapeKey}=await import('../../src/clothing/drape.js')
  const item=createGarment('sweater'),cut={indices:[0,1,2],positions:[0,0,0,1,0,0,0,1,0]}
  const rest=[0,0,0]
  const before=drapeKey(cutKey(rest,cut,item.type),item)
  cut.positions[2]+=.02
  assert.notEqual(drapeKey(cutKey(rest,cut,item.type),item),before)
})

test('the turned neckline clears a large chest before the fallback projection',async()=>{
  const {jacketBuilder}=await import('../../src/clothing/jacket-builder.js')
  const {sweaterBody}=await import('../../src/clothing/sweater-body.js')
  const state=applyPetiteFit(project('asian'))
  state.detail.breasts.left.size=state.detail.breasts.right.size=45
  const model=calculate(body,state),builder=jacketBuilder(model)
  sweaterBody(builder,body,model,createGarment('sweater'))
  const tree=bodyColliders(body,model)[0].tree
  const {positions:p,regions}=builder.finish()
  let min=Infinity
  for(let j=0;j<regions.length;j++){
    if(regions[j]!=='neckline')continue
    const i=j*3
    if(tree.closest(p[i],p[i+1],p[i+2],.05,null)){
      min=Math.min(min,tree.dx*tree.nx+tree.dy*tree.ny+tree.dz*tree.nz)
    }
  }
  assert.ok(min>.002&&min<.05,'neckline gap '+min)
})

// Intersect the rendered panels at fixed heights. Side clearance must taper
// with the ribs instead of widening abruptly above the ribbed waistband.
function extent(p,indices,y){
  let lo=Infinity,hi=-Infinity
  for(let i=0;i<indices.length;i+=3)for(let j=0;j<3;j++){
    const a=3*indices[i+j],b=3*indices[i+(j+1)%3]
    if(p[a+1]>y||p[b+1]<=y)continue
    const x=p[a]+(p[b]-p[a])*(y-p[a+1])/(p[b+1]-p[a+1])
    lo=Math.min(lo,x);hi=Math.max(hi,x)
  }
  return [lo,hi]
}
test('the frontal silhouette follows the waist and ribs on both sides without a ledge',()=>{
  const state=applyPetiteFit(project('asian')),item=createGarment('sweater')
  for(const size of [0,45,-30]){
    state.detail.breasts.left.size=state.detail.breasts.right.size=size
    const model=calculate(body,state),piece=createTailored(body,item)
    piece.update(model,item,0)
    const mesh=piece.group.children[0],g=mesh.geometry
    const indices=g.groups.filter(r=>['bodice','waistband'].includes(mesh.material[r.materialIndex].name))
      .flatMap(({start,count})=>Array.from(g.index.array.subarray(start,start+count)))
    let last
    for(let h=55;h<=160;h+=5){
      const y=waistHeight(model)+h*.001
      const skin=extent(model.positions,body.triangles,y),knit=extent(piece.positions,indices,y)
      for(const i of [0,1]){
        const gap=1000*(knit[i]-skin[i])*(i?1:-1)
        assert.ok(gap>2&&gap<18,'size '+size+' at '+h+' mm, lateral gap '+gap)
        if(last)assert.ok(Math.abs(knit[i]-last[i])<.009,'abrupt step at '+h)
      }
      last=knit
    }
    piece.dispose()
  }
})
