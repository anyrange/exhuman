import test from 'node:test'
import assert from 'node:assert/strict'
import {rig} from '../../scripts/qa/shape.mjs'
import {calculate,project} from '../../src/app/models.js'
import {applyPetiteFit} from '../../src/survey/petite-fit.js'
import {bodyColliders} from '../../src/clothing/cloth-contact.js'
import {createPattern,normalizePattern,validatePattern,mirrorPanel,sampleEdge,edgeLength,
  splitEdge,removePoint,cutPanel,meshPattern,updateAnchors,waistHeight} from '../../src/clothing/pattern.js'
const body=await rig(),frame=calculate(body,applyPetiteFit(project('asian')))
const mesh=(p,item)=>meshPattern(p,{body,frame,item})
const dist=(p,i,j)=>Math.hypot(...[0,1,2].map(k=>p[3*i+k]-p[3*j+k]))
const close=(x,y,tolerance=1e-6)=>assert.ok(Math.abs(x-y)<tolerance,x+' differs from '+y)

function checkSurface({positions,indices,rest,groups,panelIds}){
  assert.ok(positions.every(Number.isFinite))
  assert.equal(groups.reduce((sum,g)=>sum+g.count,0),indices.length)
  const d=new Set()
  for(let k=0;k<indices.length;k+=3){
    const a=indices[k],b=indices[k+1],c=indices[k+2]
    const x=i=>rest[i*2],y=i=>rest[i*2+1]
    const doubleArea=(x(b)-x(a))*(y(c)-y(a))-(x(c)-x(a))*(y(b)-y(a))
    assert.ok(Math.abs(doubleArea)>1e-11)
    assert.equal(panelIds[a],panelIds[b])
    assert.equal(panelIds[b],panelIds[c])
    for(const [v,w] of [[a,b],[b,c],[c,a]]){
      assert.ok(!d.has(v+'/'+w),'duplicate directed half-edge')
      d.add(v+'/'+w)
    }
  }
  assert.equal(new Set(indices).size,positions.length/3)
}

test('Petite garment templates form manifold meshes with closed joins and clearance from the skin',()=>{
  const original=frame.positions.slice(),tree=bodyColliders(body,frame)[0].tree
  for(const type of ['skirt','shirt','dress','custom']){
    const pattern=createPattern(type),saved=structuredClone(pattern),m=mesh(pattern)
    checkSurface(m)
    assert.deepEqual(pattern,saved)
    assert.ok(m.positions.length/3<1500)
    assert.ok(m.pins.length>0)
    assert.equal(m.anchors.length,m.pins.length)
    if(type!=='custom')assert.ok(m.seams.length>12)
    const p=m.positions
    for(const [i,j] of m.seams)assert.ok(dist(p,i,j)<.0001,'mismatched seam on '+type)
    for(let k=0;k<p.length;k+=3){
      if(!tree.closest(p[k],p[k+1],p[k+2],.015,null))continue
      const gap=tree.dx*tree.nx+tree.dy*tree.ny+tree.dz*tree.nz
      assert.ok(gap>.001,type+' skin gap '+gap+' at '+k/3)
    }
    if(type==='skirt'){
      assert.equal(m.elastic.length+2,m.pins.length)
      for(const i of m.pins)close(p[3*i+1],waistHeight(frame))
    }
  }
  assert.deepEqual(frame.positions,original)
})

test('Petite garment anchors preserve barycentric offsets through translation and rotation',()=>{
  const m=mesh(createPattern('shirt')),p=frame.positions.slice(),q=m.positions.slice()
  const rotate=arr=>{
    for(let i=0;i<arr.length;i+=3){
      const x=arr[i],z=arr[i+2]
      arr[i]=z+.12;arr[i+1]-=.014;arr[i+2]=-x
    }
  }
  rotate(p);rotate(q)
  const out=new Float32Array(q.length)
  assert.equal(updateAnchors(m,body,{...frame,positions:p},out),out)
  for(const i of m.pins)for(let k=0;k<3;k++)close(out[3*i+k],q[3*i+k])
})

test('splitting a quadratic preserves the outline, both reversed spans and authored elastic',()=>{
  const p=createPattern('skirt'),panel=p.panels[0],original=structuredClone(panel)
  panel.points[1].elastic={enabled:true,ratio:.8,strength:.9}
  const before=edgeLength(panel,1)
  Object.assign(p.seams[0].b,{start:1,end:0})
  const id=splitEdge(p,'front',1,.3)
  assert.equal(id,2)
  assert.equal(p.seams.length,5)
  close(p.seams[0].b.end,.7)
  close(p.seams[1].b.start,.7)
  assert.deepEqual(panel.points[2].elastic,panel.points[1].elastic)
  close(edgeLength(panel,1)+edgeLength(panel,2),before,.02)
  for(const t of [.03,.3,.57,.99]){
    const actual=t<=.3?sampleEdge(panel,1,t/.3):sampleEdge(panel,2,(t-.3)/.7)
    const expected=sampleEdge(original,1,t)
    close(actual.x,expected.x);close(actual.y,expected.y)
  }
  checkSurface(mesh(p))
  removePoint(p,'front',2)
  assert.ok(validatePattern(p))
  checkSurface(mesh(p))
})

test('a partial seam retains its endpoints and an interior pin follows the draft through a remesh',()=>{
  const p=createPattern('custom')
  const f=p.panels[0],b=mirrorPanel(f,'back')
  b.placement='back';p.panels.push(b)
  f.points[0].pin=b.points[0].pin=false
  p.seams=[{a:{panel:f.id,edge:2,start:.15,end:.65},b:{panel:b.id,edge:2,start:.9,end:.4}}]
  p.pins.push({panel:'front',x:370,y:192})
  const low=mesh(p)
  p.spacing=16
  const high=mesh(p)
  for(const m of [low,high]){
    checkSurface(m)
    assert.equal(m.pins.length,1)
    const [a,b]=m.seams[0],[c,d]=m.seams.at(-1)
    close(m.rest[2*a]/m.rest[2*c],105/-45)
    close(m.rest[2*b]/m.rest[2*d],120/-30)
  }
  assert.ok(high.seams.length>low.seams.length)
  assert.ok(high.positions.length>low.positions.length)
  for(let i=0;i<3;i++)close(low.positions[low.pins[0]*3+i],high.positions[high.pins[0]*3+i])
})

test('cut across a panel partitions seams and preserves both sides of the split',()=>{
  const p=createPattern('skirt')
  p.pins.push({panel:'front',x:365,y:55},{panel:'front',x:365,y:430})
  const newId=cutPanel(p,'front',{edge:1,t:.5},{edge:5,t:.5})
  assert.equal(p.panels.length,3)
  assert.equal(p.seams.length,6)
  assert.deepEqual(new Set(p.pins.map(q=>q.panel)),new Set(['front',newId]))
  assert.deepEqual(normalizePattern(JSON.parse(JSON.stringify(p)),'skirt',true),p)
  const m=mesh(p)
  checkSurface(m)
  for(const [i,j] of m.seams)assert.ok(dist(m.positions,i,j)<.0001)
})

test('concave panels, mirrored controls, directional grain and fit remain editable',()=>{
  const p=createPattern('custom'),f=p.panels[0]
  f.points=[{x:110,y:0},{x:410,y:0},{x:410,y:60},{x:220,y:60},{x:220,y:310,cx:180,cy:335},{x:110,y:310}]
  const b=mirrorPanel(f,'back');b.placement='back'
  assert.equal(b.points[4].cx,340)
  p.panels.push(b)
  const m=mesh(p)
  checkSurface(m)
  f.grain=90
  const rotated=mesh(p)
  assert.deepEqual(rotated.positions,m.positions)
  close(rotated.rest[0],-m.rest[1]);close(rotated.rest[1],m.rest[0])
  const fitted=mesh(p,{regions:{whole:{fit:{ease:25,length:120,offset:12}}}})
  close(fitted.rest[1],rotated.rest[1]*1.25)
  assert.notDeepEqual(fitted.positions,rotated.positions)
})

test('crossed outlines and invalid seam references cannot overwrite a valid cut',()=>{
  const p=createPattern('custom'),before=structuredClone(p)
  assert.throws(()=>cutPanel(p,'front',{edge:0,t:0},{edge:3,t:1}))
  assert.deepEqual(p,before)
  const points=p.panels[0].points
  ;[points[1],points[2]]=[points[2],points[1]]
  assert.throws(()=>normalizePattern(p,'custom',true),/crosses/)
  assert.deepEqual(normalizePattern(p,'custom'),before)
  const bad=createPattern('shirt')
  bad.seams[0].a.edge=88
  assert.throws(()=>mesh(bad),/Seam/)
  bad.panels[0].id='__proto__'
  assert.throws(()=>validatePattern(bad),/ID/)
})

test('a fixed cut preserves millimetres independently of the avatar',()=>{
  const p=createPattern('custom')
  const m=mesh(p)
  const width=Math.max(...m.rest.filter((v,i)=>!(i%2)))-Math.min(...m.rest.filter((v,i)=>!(i%2)))
  close(width,.300)
  const height=Math.max(...m.rest.filter((v,i)=>i%2))-Math.min(...m.rest.filter((v,i)=>i%2))
  close(height,.320)
  const resized=mesh(p,{regions:{whole:{fit:{autoSize:true}}}})
  assert.notDeepEqual(resized.rest,m.rest)
  const skirt=mesh(createPattern('skirt'),{regions:{whole:{fit:{autoSize:false}}}})
  let total=0
  for(const [i,j] of skirt.elastic)total+=Math.hypot(skirt.rest[2*i]-skirt.rest[2*j],skirt.rest[2*i+1]-skirt.rest[2*j+1])
  close(total,.720)
})

test('The Petite knife-pleated skirt has returning folds, an aligned hem and closed side seams',async()=>{
  const {setPleats,applyKnifePleats}=await import('../../src/clothing/pleated-skirt.js')
  const {createGarment}=await import('../../src/clothing/wardrobe.js')
  const item=applyKnifePleats(createGarment('skirt'))
  const {pattern:p}=item
  assert.deepEqual(normalizePattern(JSON.parse(JSON.stringify(p)),'skirt',true),p)
  const m=mesh(p,item)
  checkSurface(m)
  for(const [a,b] of m.seams)assert.ok(dist(m.positions,a,b)<.0001)
  const hem=[],xs=[]
  for(let i=0;i<m.panelIds.length;i++)if(m.panelIds[i]===0&&!m.uv[2*i+1]){
    hem.push(i);xs.push(m.positions[3*i])
  }
  assert.equal(hem.length,41)
  assert.ok(Math.max(...xs)-Math.min(...xs)>.45)
  // A real knife pleat doubles back instead of merely modulating the radius.
  const x=i=>m.positions[3*hem[i]]
  assert.ok(x(17)>x(18)&&x(22)>x(23))
  assert.equal(m.creases.filter(([a,b])=>!m.uv[2*b+1]).length,32)
  const moved={...frame,joints:frame.joints.slice(),positions:frame.positions.slice()}
  for(const data of [moved.joints,moved.positions])for(let k=1;k<data.length;k+=3)data[k]+=.04
  const anchor=m.positions.slice()
  updateAnchors(m,body,moved,anchor)
  for(let k=1;k<anchor.length;k+=3)close(anchor[k],m.positions[k]+.04,2e-6)
  p.pleats.count=12
  const less=mesh(p,item)
  assert.equal(less.creases.filter(([a,b])=>!less.uv[2*b+1]).length,24)
  setPleats(item,false)
  const plain=mesh(p,item)
  assert.equal(plain.pleats,undefined)
  assert.ok(plain.uv.filter((v,i)=>i%2&&v===0).length>20)
  assert.ok(plain.uv.filter((v,i)=>i%2).every(v=>v>=0))
  for(const [a,b] of plain.seams)assert.ok(dist(plain.positions,a,b)<.0001)
})

test('the resting knife skirt has no baked-in gust lifting one side of the hem',async()=>{
  const {applyKnifePleats}=await import('../../src/clothing/pleated-skirt.js')
  const {createGarment}=await import('../../src/clothing/wardrobe.js')
  const item=applyKnifePleats(createGarment('skirt')),g=mesh(item.pattern,item)
  const bottoms=[]
  for(let i=0;i<g.panelIds.length;i++)if(!g.uv[2*i+1])bottoms.push(g.positions[3*i+1])
  assert.ok(Math.max(...bottoms)-Math.min(...bottoms)<.012)
})
