import test from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {N,stride,guides,settings,validateGroom} from '../../src/hair-studio/curves.ts'
import {setGuideWidth,packLockWidth} from '../../src/hair-studio/guide-width.ts'
import {finishSolve,fitDefaults,validateGroomAsset} from '../../src/hair-studio/import.ts'
import {strands} from '../../src/hair-studio/render.ts'
import {buildLocks} from '../../src/hair-studio/locks/build.ts'
import {hybridHair} from '../../src/hair-studio/locks/render.ts'
import {detailOrder} from '../../src/hair-studio/locks/render-geometry.ts'
import {portraitStrands} from '../../src/hair-studio/locks/portrait-strands.ts'

const count=36,ids=Uint16Array.from({length:count},(_,i)=>i%2)
const fibers={out:new Float32Array(count*stride),ids,keys:Uint32Array.from(ids,(_,i)=>i),
  holds:Float32Array.of(.4,.5),zones:Uint8Array.of(1,2),cut:'custom',shade:new Float32Array(count).fill(1)}
for(let i=0;i<count;i++)for(let j=0;j<N;j++){
  const t=j/(N-1)
  fibers.out.set([.01*Math.sin(4*t)+i*.0006,1.7-.2*t,.08+.001*Math.sin(i)],i*stride+j*3)
}
const bake=buildLocks(fibers),locks=bake.rig.parent.length
const styled={out:fibers.out.slice(0,2*stride)}
const look=groom=>({hairColor:'#ebd5c0',groom})
const identity=()=>Array(guides).fill(100)

test('guide widths reject malformed archives and are cleared by a new mesh solve',()=>{
  const input=v=>({...settings(),guideWidths:v})
  for(const v of [null,{},[100],new Array(guides),...[-1,49,180.5,181,'100',NaN].map(x=>identity().fill(x))])
    assert.throws(()=>validateGroom(input(v),false))
  const g={...settings('custom'),fit:{...fitDefaults,follow:false},pending:true}
  setGuideWidth(g,[1],180)
  validateGroom(g,true)
  validateGroomAsset(g,{src:new Float32Array(2*stride)})
  assert.throws(()=>validateGroomAsset(g,{src:new Float32Array(stride)}),/missing hair guide/)
  assert.equal(finishSolve(g,{links:Uint16Array.of(0)}).guideWidths,undefined)
  assert.equal(g.guideWidths[1],180)
})

test('standard, shared and detailed ribbons reuse the same fitted hair, color, masks and motion',()=>{
  for(const [authored,fine] of [[false,false],[true,false],[false,true],[true,true]]){
    const groom={...settings('bob'),density:count,strandDetail:fine,rootLength:25}
    const data=authored?{...fibers,inner:new Uint8Array(count),widths:new Uint8Array(count*N).fill(223)}:fibers
    const view=strands({anchors:authored,wispStart:1},styled,groom,null,data)
    try{
      const {mesh,motion}=view,u=mesh.material.uniforms,geometry=mesh.geometry
      view.update(look(groom))
      const maps=[u.fiberInfo,u.fiberPath,u.fiberShape,u.extinction,u.centers].map(t=>t?.value)
      const versions=maps.map(t=>t?.version)
      motion.image.data[4]=.01
      motion.needsUpdate=true
      const version=motion.version,original=structuredClone(data)
      setGuideWidth(groom,[1],175)
      view.update(look(groom),true)
      const map=u.rootLengths.value
      assert.equal(map.image.height,2)
      assert.equal(map.image.data[0],fine?Math.fround(.025):0)
      assert.deepEqual([...map.image.data.slice(guides,guides+2)],[1,1.75])
      assert.equal(u.hasGuideWidths.value,true)
      const upload=map.version
      view.update(look(groom),true)
      assert.equal(map.version,upload)
      assert.equal(mesh.geometry,geometry)
      assert.deepEqual(maps.map(t=>t?.version),versions)
      assert.equal(motion.version,version)
      assert.equal(u.tint.value.getHexString(),'ebd5c0')
      assert.deepEqual(data,original)
      view.suspend();assert.equal(u.rootLengths.value,null)
      view.resume();assert.equal(u.rootLengths.value.image.data[guides+1],1.75)
      setGuideWidth(groom,[1],100)
      view.update(look(groom))
      assert.equal(u.hasGuideWidths.value,false)
      assert.equal(u.rootLengths.value?.image.data[guides+1],fine?1:undefined)
    }finally{view.dispose()}
  }
})

test('Hybrid binds width to each follower in section and legacy detail order without changing lock IDs',()=>{
  const g=settings(),original=bake.fiberLocks.slice()
  setGuideWidth(g,[1],175)
  for(const sections of [true,false]){
    const view=hybridHair(sections?bake:{...bake,exposure:null},fibers,null,null,1)
    try{
      const [core,,detail]=view.mesh.children
      const binding=sections?core.material.uniforms.fiberInfo.value:detail.geometry.attributes.detail
      const data=sections?binding.image.data:binding.array,step=sections?4:2
      const order=sections?fibers.keys:detailOrder(bake,fibers),initial=data.slice()
      view.update(look(g),true)
      for(let i=0;i<order.length;i++){
        const id=order[i],k=step*i
        assert.equal(data[k],original[id]+(ids[id]?175/256:0))
        assert.equal(data[k+1],initial[k+1])
      }
      const version=binding.version
      view.update(look(g),true)
      assert.equal(binding.version,version)
      view.update(look(settings()))
      assert.deepEqual(data,initial)
      assert.deepEqual(bake.fiberLocks,original)
    }finally{view.dispose()}
  }
  for(let pct=50;pct<=180;pct++){
    const code=Math.fround(packLockWidth(4095,pct))
    assert.equal(Math.floor(code),4095)
    assert.equal((code-4095)*256,pct===100?0:pct)
  }
})

test('portrait GLB detail ribbons scale locally and keep their centerlines and topology',()=>{
  const original=portraitStrands(bake,fibers),guideWidths=identity()
  guideWidths[1]=175
  const wide=portraitStrands(bake,fibers,{guideWidths})
  assert.ok(wide.fiberIds.length&&wide.fiberIds.some(i=>ids[i]))
  assert.deepEqual(wide.indices,original.indices)
  assert.deepEqual(wide.fiberIds,original.fiberIds)
  const point=(g,i)=>new Vector3().fromArray(g.positions,i*3)
  for(let i=0;i<wide.fiberIds.length;i+=2){
    const a=point(wide,i),b=point(wide,i+1),c=point(original,i),d=point(original,i+1)
    const scale=ids[wide.fiberIds[i]]?1.75:1
    assert.ok(Math.abs(a.distanceTo(b)-scale*c.distanceTo(d))<3e-7)
    assert.ok(a.add(b).distanceTo(c.add(d))<3e-7)
  }
})
