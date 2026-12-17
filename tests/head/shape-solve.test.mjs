import test from 'node:test'
import assert from 'node:assert/strict'
import {BufferGeometry,BufferAttribute} from 'three'
import {MeshBVH} from 'three-mesh-bvh'
import {data,pose} from '../../scripts/precision/measure.mjs'
import {fitSurface} from '../../src/precision/solve/fit.js'
import {point} from '../../src/precision/solve/surface.js'
import {HEAD} from '../../src/head/archive.js'
function target(head){
 const p=pose(head),g=new BufferGeometry(),v=new Float32Array(3*HEAD),t=[]
 for(let i=0;i<HEAD;i++)point(p,i).toArray(v,3*i)
 for(let i=0;i<data.triangles.length;i+=3){
   const [a,b,c]=data.triangles.subarray(i,i+3)
   if(Math.max(a,b,c)<HEAD)t.push(a,b,c)
 }
 g.setAttribute('position',new BufferAttribute(v,3));g.setIndex(t)
 return new MeshBVH(g)
}
test('recover known bilateral jaw, chin, forehead and nose changes from a surface',()=>{
 const head={preset:'lena',expression:{smile:.3}}
 const copy=structuredClone(head)
 const edit={jawBorder:42,chinFold:-35,columellaTilt:48,foreheadPlane:-38}
 const bvh=target({...head,anatomy:{left:edit,right:{...edit,jawBorder:18}}})
 const {head:result,report}=fitSurface({data,pose,head,bvh,include:k=>Object.hasOwn(edit,k),penalty:.0001})
 assert.deepEqual(head,copy)
 const {history}=report
 console.log(report.changes,history.map(a=>a.validation.All.mean))
 assert.ok(history.length>=2)
 assert.ok(history.slice(1).every((s,i)=>s.loss<history[i].loss))
 assert.ok(history.at(-1).validation.All.mean<.04)
 assert.ok(Math.abs(result.anatomy.left.jawBorder-42)<5)
 assert.ok(Math.abs(result.anatomy.right.jawBorder-18)<5)
 assert.deepEqual(head.expression,result.expression)
})
