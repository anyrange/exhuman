import {test} from 'node:test'
import assert from 'node:assert/strict'
import {rig} from '../../scripts/qa/shape.mjs'
import {calculate,project} from '../../src/app/models.js'
import {applyPetiteFit} from '../../src/survey/petite-fit.js'
import {bodyColliders} from '../../src/clothing/cloth-contact.js'
import {jacketBuilder} from '../../src/clothing/jacket-builder.js'
import {sweaterBody,bindSweaterCollar} from '../../src/clothing/sweater-body.js'
import {createGarment} from '../../src/clothing/wardrobe.js'
import {createPoser} from '../../src/posing/index.js'

const body=await rig(),ref=calculate(body,applyPetiteFit(project('asian')))
const item=createGarment('sweater'),builder=jacketBuilder(ref)
sweaterBody(builder,body,ref,item)
const cut=builder.finish()

test('pullover side seams coincide below the sleeve, including both faces of the welt',()=>{
  const {regions,positions:p,uv}=cut
  for(const key of ['bodice','waistband']){
    const edge=new Map()
    for(let i=0;i<regions.length;i++){
      if(regions[i]!==key||p[3*i+1]>builder.waist+.167)continue
      if(Math.abs(Math.abs(uv[2*i])-.224)>1e-6)continue
      // The two panels have separate normal and UV indices. Compare every
      // matched XYZ rather than the outer width of the entire waistband.
      const point=[0,1,2].map(k=>Math.round(p[3*i+k]*1e6)).join(',')
      edge.set(point,(edge.get(point)||0)+1)
    }
    assert.ok(edge.size>=20)
    for(const [point,count] of edge)assert.equal(count,2,key+' open at '+point)
  }
})

test('turnover clears the body, follows the lowering arm and retains its width',()=>{
  const pose=createPoser({...body,...ref.skin,poseSkin:null})
  const correct=bindSweaterCollar(body,ref,item,cut)
  let previous=Infinity
  for(const name of ['asianFitted','a','relaxed']){
    const frame=pose(ref.rest,name,{})
    const tree=bodyColliders(body,frame)[0].tree
    const p=cut.positions.slice()
    correct(frame,p)
    let low=Infinity,high=-Infinity,gap=Infinity
    for(let i=0;i<p.length;i+=3){
      const shoulder=cut.regions[i/3]==='neckline'&&p[i]>.221
      if(shoulder){
        low=Math.min(low,p[i+1]);high=Math.max(high,p[i+1])
      }else if(name!=='asianFitted')continue
      if(tree.closest(p[i],p[i+1],p[i+2],.1,null)){
        gap=Math.min(gap,tree.dx*tree.nx+tree.dy*tree.ny+tree.dz*tree.nz)
      }
    }
    assert.ok(gap>.002,name+' clearance '+gap)
    assert.ok(high<previous-.01,name+' shoulder should descend')
    assert.ok(high-low>.06&&high-low<.18)
    if(name==='relaxed'){
      // The top edge remains above the arm joint and the hem below it.
      const arm=frame.joints[3*body.jointNames.indexOf('upperarm_l')+1]
      assert.ok(high>arm&&low<arm-.06)
    }
    previous=high
  }
})

test('the entire inner fold has a continuous sewn return to the top of the bodice',()=>{
  const {indices,groups,regions,positions}=cut
  const first=regions.indexOf('neckline')
  const {start,count}=groups.find(g=>g.name==='neckline')
  const panel=new Set()
  const top=groups.find(g=>g.name==='bodice')
  for(const i of new Set(indices.subarray(top.start,top.start+top.count)))panel.add(positions.slice(i*3,i*3+3).join(','))
  const sewn=new Set()
  for(let i=start;i<start+count;i+=3){
    const tri=Array.from(indices.subarray(i,i+3))
    const edge=tri.filter(v=>v<first+257*20&&(v-first)%20===16)
    if(edge.length!==2)continue
    const facing=tri.find(v=>!edge.includes(v))
    if(panel.has(positions.slice(facing*3,facing*3+3).join(',')))sewn.add(Math.min(...edge))
  }
  assert.equal(sewn.size,256)
  // The start and end of each half must meet on the same bodice point.
  const facing=first+257*20,half=(regions.length-facing)/2
  const xyz=i=>positions.slice(i*3,i*3+3)
  for(const i of [facing,facing+half-1]){
    const other=xyz(i+half)
    assert.ok(xyz(i).every((v,k)=>Math.abs(v-other[k])<1e-7))
  }
})
