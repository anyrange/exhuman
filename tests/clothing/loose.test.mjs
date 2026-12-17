import {HEAD} from '../../src/head/archive.js'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Color,Vector3} from 'three'
import {rig} from '../../scripts/qa/shape.mjs'
import {calculate,project} from '../../src/app/models.js'
import {applyPetiteFit} from '../../src/survey/petite-fit.js'
import {createGarment,editRegion} from '../../src/clothing/wardrobe.js'
import {createLoose} from '../../src/clothing/loose.js'
import {applyKnifePleats} from '../../src/clothing/pleated-skirt.js'
import {layerTree} from '../../src/clothing/cloth-contact.js'
import {garmentUniforms} from '../../src/clothing/shader.js'

const body=await rig()
const frame=calculate(body,applyPetiteFit(project('asian')))
const step=1/60
const at=(p,i)=>new Vector3().fromArray(p,3*i)

test('all pattern templates drape onto the editor body without altering it or the design',()=>{
  const original=frame.positions.slice()
  for(const type of ['skirt','shirt','dress','custom']){
    const item=createGarment(type)
    const design=structuredClone(item)
    const piece=createLoose(body,item,frame)
    try{
      for(let i=0;i<8;i++)piece.update(frame,item,step)
      const mesh=piece.group.children[0],g=mesh.geometry
      assert.ok(piece.active)
      assert.equal(g.groups.length,item.pattern.panels.length)
      assert.equal(g.index.count,g.groups.reduce((n,x)=>n+x.count,0))
      assert.deepEqual(g.attributes.position.array.subarray(0,piece.cloth.positions.length),piece.cloth.positions)
      assert.equal(g.index.count,4*piece.cloth.indices.length)
      assert.ok(g.boundingSphere.radius>.01&&g.boundingSphere.radius<1.5,type)
      for(const attr of Object.values(g.attributes)){
        assert.equal(attr.count,g.attributes.position.count)
        assert.ok(attr.array.every(Number.isFinite))
      }
      assert.ok(piece.cloth.pinned.some(Boolean),type)
      assert.deepEqual(item,design)
    }finally{piece.dispose()}
  }
  assert.deepEqual(frame.positions,original)
})

test('per-panel shading does not reset drape, damage or pins, while editing the pattern replaces geometry',()=>{
  const item=createGarment('skirt')
  const runtime=createLoose(body,item,frame)
  try{
    runtime.update(frame,item,step)
    const cloth=runtime.cloth,mesh=runtime.group.children[0],materials=mesh.material
    const i=cloth.pinned.findIndex(flag=>!flag)
    assert.deepEqual(runtime.pinIndices(),[])
    runtime.pin(i)
    assert.deepEqual(runtime.pinIndices(),[i])
    runtime.update(frame,item,0)
    const p=cloth.positions.slice()
    editRegion(item,'front','material','color','#ff0022')
    runtime.update(frame,item,0,'strain')
    assert.equal(runtime.cloth,cloth)
    assert.equal(cloth.pinned[i],1)
    assert.deepEqual(cloth.positions,p)
    const front=materials.find(m=>m.name==='front')
    assert.ok(front.color.equals(new Color('#ff0022')))
    assert.ok(!front.color.equals(materials.find(m=>m.name==='back').color))
    assert.equal(garmentUniforms(front).g_diagnostic.value,1)
    let disposed=0
    mesh.geometry.addEventListener('dispose',()=>disposed++)
    item.pattern.panels[0].points[3].x+=8
    runtime.update(frame,item,0)
    assert.notEqual(runtime.cloth,cloth)
    assert.deepEqual(runtime.pinIndices(),[])
    assert.equal(disposed,1)
    assert.equal(garmentUniforms(front),undefined)
    assert.equal(runtime.group.children.length,1)
    assert.equal(runtime.group.children[0].material[0].color.getHex(),0xff0022)
  }finally{runtime.dispose()}
  assert.equal(runtime.group.children.length,0)
  assert.equal(runtime.active,false)
})

test('split editor trim follows the draped panel and stays out of cloth picking',()=>{
  const item=createGarment('shirt')
  const runtime=createLoose(body,item,frame)
  try{
    runtime.update(frame,item,step,'',[],'front')
    const mesh=runtime.group.children[0]
    const trim=mesh.children.find(child=>child.isLineSegments)
    assert.ok(trim)
    const pos=trim.geometry.attributes.position
    assert.ok(pos.count>2&&pos.count<mesh.geometry.groups[0].count)
    const before=pos.array.slice()
    const hits=[]
    trim.raycast(null,hits)
    assert.deepEqual(hits,[])
    runtime.update(frame,item,step,'',[],'front')
    // A still has no background simulation. Move an actual boundary pin.
    assert.deepEqual(before,pos.array)
    const i=runtime.cloth.pinned.findIndex(Boolean)
    const dest=at(runtime.cloth.positions,i).add(new Vector3(.01,0,0))
    runtime.pull(i,dest.toArray())
    runtime.update(frame,item,step,'',[],'front')
    assert.ok(before.some((v,i)=>pos.array[i]!==v))
    runtime.release()
    runtime.update(frame,item,0,'',[],'back')
    assert.equal(trim.parent,null)
    assert.equal(mesh.children.length,1)
    runtime.update(frame,item,0)
    assert.equal(mesh.children.length,0)
  }finally{runtime.dispose()}
})

test('pick and pull use garment-local coordinates in side-by-side comparison, then reset the test',()=>{
  const item=createGarment('skirt')
  const runtime=createLoose(body,item,frame)
  try{
    runtime.update(frame,item,step)
    const {positions,indices,pinned}=runtime.cloth
    const mesh=runtime.group.children[0]
    runtime.group.position.set(.45,0,-.2)
    runtime.group.rotation.y=.2
    const j=indices.findIndex(i=>!pinned[i])
    const index=indices[j],off=j-j%3
    const face={a:indices[off],b:indices[off+1],c:indices[off+2],materialIndex:0}
    const vertex=at(positions,index)
    const hit={object:mesh,face,faceIndex:off/3*4,point:mesh.localToWorld(vertex.clone())}
    assert.equal(runtime.pick(hit).index,index)
    assert.equal(runtime.pick(hit).region,'front')
    const target=vertex.add(new Vector3(0,.01,.03))
    runtime.pull(hit,target.toArray())
    runtime.update(frame,item,step)
    assert.ok(at(positions,index).distanceTo(target)<1e-5)
    runtime.release()
    runtime.pin(index)
    assert.equal(pinned[index],1)
    runtime.pin(index,false)
    assert.deepEqual(runtime.pinIndices(),[])
    runtime.pin(index)
    runtime.reset()
    assert.deepEqual(runtime.pinIndices(),[])
    assert.equal(runtime.cloth.pinned[index],0)
    assert.equal(runtime.diagnostics().damage,0)
    assert.equal(runtime.active,true)
  }finally{runtime.dispose()}
})

test('pins follow in-place pose updates and the pattern refits a changed rest surface',()=>{
  const item=createGarment('skirt')
  const pose={...frame,positions:frame.positions.slice()}
  const runtime=createLoose(body,item,pose)
  try{
    runtime.update(pose,item,step)
    const cloth=runtime.cloth
    const index=cloth.pinned.findIndex(Boolean)
    const p=at(cloth.positions,index)
    for(let k=0;k<pose.positions.length;k+=3)pose.positions[k]+=.012
    runtime.update(pose,item,0)
    assert.equal(cloth,runtime.cloth)
    assert.ok(Math.abs(at(cloth.positions,index).x-p.x-.012)<1e-5)
    const different={...frame,restPositions:frame.restPositions.slice()}
    different.restPositions[0]+=.01 // portrait
    runtime.update(different,item,0)
    assert.equal(cloth,runtime.cloth)
    different.restPositions=different.restPositions.slice()
    different.restPositions[HEAD*3]+=.01 // body
    runtime.update(different,item,0)
    assert.notEqual(cloth,runtime.cloth)
  }finally{runtime.dispose()}
})

test('moving waist feedback cannot keep a garment awake forever',()=>{
  const item=createGarment('skirt')
  const pose={...frame,positions:frame.positions.slice()}
  const runtime=createLoose(body,item,pose)
  try{
    runtime.update(pose,item,0)
    for(let n=0;n<30;n++){
      // The body contact solver mutates a reused buffer each pass.
      pose.positions[0]+=.000001
      runtime.update(pose,item,1/30)
    }
    assert.equal(runtime.active,false)
    pose.positions[0]+=.000001
    runtime.update(pose,item,0)
    assert.equal(runtime.active,true)
  }finally{runtime.dispose()}
})

test('a custom elastic edge supplies pressure samples while paused and clears them on recut',()=>{
  const item=createGarment('custom')
  const edge=item.pattern.panels[0].points.find(p=>p.pin)
  edge.elastic={enabled:true,ratio:.9,strength:.7}
  const runtime=createLoose(body,item,frame)
  try{
    runtime.update(frame,item,0)
    const edges=runtime.elasticEdges(),before=runtime.cloth.positions.slice()
    assert.ok(edges.length>0)
    assert.ok(edges.every(({a,b,load})=>Number.isFinite(a.touch+b.touch)&&load>0))
    item.regions.whole.contact.enabled=true
    runtime.update(frame,item,0)
    assert.equal(runtime.elasticEdges(),edges)
    assert.deepEqual(runtime.cloth.positions,before)
    edge.elastic.enabled=false
    runtime.update(frame,item,0)
    assert.equal(runtime.elasticEdges().length,0)
  }finally{runtime.dispose()}
})

test('both layering orders keep waist folds outside the inner garment',()=>{
  for(const [first,second] of [['shirt','skirt'],['skirt','shirt']]){
    const base=createGarment(first),top=createGarment(second)
    const inner=createLoose(body,base,frame),outer=createLoose(body,top,frame,{layer:1})
    try{
      for(let i=0;i<12;i++)inner.update(frame,base,step)
      for(let i=0;i<12;i++){
        inner.update(frame,base,step)
        outer.update(frame,top,step,'',[inner.cloth])
      }
      const shell=inner.group.children[0].geometry
      const tree=layerTree({positions:shell.attributes.position.array,indices:shell.index.array})
      const g=outer.group.children[0].geometry,p=g.attributes.position.array,t=g.index.array
      let samples=0,minimum=Infinity
      function check(x,y,z){
        if(!tree.closest(x,y,z,.025))return
        const {dx,dy,dz,nx,ny,nz}=tree
        const gap=dx*nx+dy*ny+dz*nz
        if(dx*dx+dy*dy+dz*dz-gap*gap>.002**2)return
        minimum=Math.min(minimum,gap)
        samples++
      }
      for(let i=0;i<p.length;i+=3)check(p[i],p[i+1],p[i+2])
      for(let i=0;i<t.length;i+=3){
        const a=3*t[i],b=3*t[i+1],c=3*t[i+2]
        check((p[a]+p[b]+p[c])/3,(p[a+1]+p[b+1]+p[c+1])/3,(p[a+2]+p[b+2]+p[c+2])/3)
      }
      assert.ok(samples>100)
      assert.ok(minimum>=0,`${second} entered ${first} by ${-minimum*1000} mm`)
    }finally{inner.dispose();outer.dispose()}
  }
})

test('knife pleats split normals along sharp folds without breaking the hem stripe',()=>{
  const item=applyKnifePleats(createGarment('skirt'))
  const runtime=createLoose(body,item,frame)
  try{
    for(let i=0;i<12;i++)runtime.update(frame,item,step)
    const g=runtime.group.children[0].geometry
    const {position,uv,normal,pleatGrain}=g.attributes
    assert.equal(pleatGrain.count,position.count)
    const triangles=runtime.cloth.indices
    const mids=new Map()
    let sharp=0,hem=0
    for(let k=0;k<triangles.length;k+=3){
      for(let j=0;j<3;j++){
        const a=triangles[k+j],b=triangles[k+(j+1)%3]
        const edge=Math.min(a,b)*position.count+Math.max(a,b)
        const mid=g.index.array[4*k+3*j+1]
        const height=(uv.getY(a)+uv.getY(b))/2
        assert.ok(Math.abs(height-uv.getY(mid))<1e-6)
        if(height===0){
          hem++
          assert.ok(position.getY(mid)<.96)
        }
        const other=mids.get(edge)
        mids.set(edge,mid)
        if(other==null||mid===other)continue
        assert.ok(at(position.array,mid).equals(at(position.array,other)))
        assert.equal(uv.getX(mid),uv.getX(other))
        assert.equal(uv.getY(mid),uv.getY(other))
        assert.ok(at(pleatGrain.array,mid).equals(at(pleatGrain.array,other)))
        assert.equal(pleatGrain.getX(a),pleatGrain.getX(b))
        assert.ok([2,3].includes(pleatGrain.getY(mid)%5))
        if(at(normal.array,mid).dot(at(normal.array,other))<.8)sharp++
      }
    }
    assert.ok(hem>=item.pattern.pleats.count)
    assert.ok(sharp>=item.pattern.pleats.count)
  }finally{runtime.dispose()}
})
