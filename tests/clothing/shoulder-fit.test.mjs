import {test} from 'node:test'
import assert from 'node:assert/strict'
import {rig} from '../../scripts/qa/shape.mjs'
import {calculate,project} from '../../src/app/models.js'
import {applyPetiteFit} from '../../src/survey/petite-fit.js'
import {createGarment} from '../../src/clothing/wardrobe.js'
import {createTailored} from '../../src/clothing/tailored.js'
import {bodyColliders} from '../../src/clothing/cloth-contact.js'

const body=await rig()
const state=applyPetiteFit(project('asian'))

// Sample the fabric over the upper arm joint, excluding decorations and the
// deliberately exposed shoulder. Use surface distance even when the arm turns.
function shoulderGaps(piece,frame,side,tree){
  const j=body.jointNames.indexOf('upperarm_'+side)*3
  const [x,y,z]=frame.joints.slice(j,j+3)
  const mesh=piece.group.children[0],g=mesh.geometry,p=piece.positions
  const gaps={}
  for(const {start,count,materialIndex} of g.groups){
    const name=mesh.material[materialIndex].name
    if(!['bodice','sleeves','neckline'].includes(name))continue
    const mm=gaps[name]=[]
    for(const id of new Set(g.index.array.subarray(start,start+count))){
      const i=id*3
      if(Math.abs(p[i]-x)>.05||p[i+1]<y+.025||Math.abs(p[i+2]-z)>.045)continue
      assert.ok(tree.closest(p[i],p[i+1],p[i+2],.2,null))
      mm.push(1000*(tree.dx*tree.nx+tree.dy*tree.ny+tree.dz*tree.nz))
    }
    mm.sort((a,b)=>a-b)
  }
  return gaps
}

for(const type of ['jacket','sweater'])test(type+' shoulder follows the deltoid from spread to lowered arms',()=>{
  const item=createGarment(type),model=calculate(body,state)
  const piece=createTailored(body,item,{identity:()=>model})
  const limits=type==='jacket'?{bodice:9,sleeves:14}:{bodice:13,sleeves:17,neckline:19}
  for(const pose of ['asianFitted','a','relaxed']){
    const frame=calculate(body,{...state,pose})
    piece.update(frame,item,0)
    const tree=bodyColliders(body,frame)[0].tree
    for(const side of type==='jacket'?['r','l']:['r']){
      const gaps=shoulderGaps(piece,frame,side,tree)
      for(const [name,limit] of Object.entries(limits)){
        const samples=gaps[name],label=pose+' '+side+' '+name
        assert.ok(samples.length>=25,label+' has insufficient coverage')
        assert.ok(samples[0]>1.5,label+' intersects skin or loses clearance at '+samples[0]+' mm')
        const median=samples[Math.floor(samples.length/2)]
        assert.ok(median<=limit,label+' floats '+median+' mm over the shoulder')
      }
    }
  }
  piece.dispose()
})
