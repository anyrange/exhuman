import test from 'node:test'
import assert from 'node:assert/strict'
import {rig} from '../../scripts/qa/shape.mjs'
import {bindRuntime,stateFor} from '../../src/app/runtime.js'
import {loadEpicPresets} from '../../src/presets/epic.js'

const root=await rig(),library=await loadEpicPresets(root)
const layer=(region,weight)=>({region,symmetry:true,type:'Both',sources:[{key:'asian',weight},{key:'neutral',weight:0}]})
async function session(){
  const s=stateFor('neutral','epic')
  s.targets={}
  s.layers=[{...layer('bicep_l',.4),sealed:true},layer('thigh_l',.1)]
  const ctx={s,library,body:root,runtime:{root,library}}
  bindRuntime(ctx)
  await ctx.prepareBlend()
  return ctx
}
function distances(a,b){
  let max=0,sum=0
  for(let i=0;i<a.length;i+=3){
    const d=Math.hypot(a[i]-b[i],a[i+1]-b[i+1],a[i+2]-b[i+2])
    max=Math.max(max,d);sum+=d*d
  }
  return {max,rms:Math.sqrt(sum*3/a.length)}
}
test('moving the active blend reuses sealed layers and invalidates them when edited',async t=>{
  const c=await session()
  const sample=t.mock.method(root.native,'blendRegions')
  const initial=c.fitIdentity().raw.slice()
  const op=c.s.layers.at(-1)
  op.sources[0].weight=.8
  const edited=c.fitIdentity().raw.slice()
  assert.notDeepEqual(edited,initial)
  assert.equal(sample.mock.callCount(),3)
  c.s.layers[0].sources[0].weight=.9
  const changed=c.fitIdentity().raw.slice()
  assert.notDeepEqual(changed,edited)
  await c.prepareBlend()
  assert.deepEqual(c.fitIdentity().raw,changed)
})
test('live blend previews the current weights without refitting, then releases to the exact fresh mesh',async t=>{
  const c=await session(),preview={}
  const move=()=>c.fitIdentity(false,c.s,{blendPreview:preview})
  const start=move().positions.slice(),revision=root.native.revision
  const regions=t.mock.method(root.native,'blendRegions')
  const [a,b]=c.s.layers.at(-1).sources
  a.weight=.7;b.weight=.24
  const next=move(),p=next.positions.slice(),raw=next.raw.slice()
  assert.ok(distances(start,p).max>.001)
  assert.equal(root.native.revision,revision)
  a.weight=.22;b.weight=0;move()
  a.weight=.7;b.weight=.24
  assert.deepEqual(move().positions,p)
  assert.equal(regions.mock.callCount(),0)
  const final=c.fitIdentity()
  assert.deepEqual(final.raw,raw)
  const error=distances(p,final.positions)
  assert.ok(error.rms<.001&&error.max<.005,JSON.stringify(error))
  const expected=final.positions.slice(),values=final.values.slice()
  await c.prepareBlend()
  const fresh=c.fitIdentity()
  assert.deepEqual(fresh.positions,expected)
  assert.deepEqual(fresh.values,values)
})

test('preparing design donors leaves the displayed pose buffers intact and matches a captured body',async()=>{
  const s=stateFor('neutral','epic')
  const c={s,library,body:root,runtime:{root,library}}
  bindRuntime(c)
  const {project,calculate}=await import('../../src/app/models.js')
  const live=calculate(root,c.s),before=live.positions.slice()
  c.s.layers=[layer('bicep_l',.3)]
  const plan=await c.planBlend()
  assert.ok(live.positions.every((v,i)=>v===before[i]),'donor evaluation overwrote the visible pose')
  const actual=plan.layers.at(-1)[0]
  const expected=library.fromFrame(calculate(root,project('asian'),{detail:{},clean:false,head:undefined}))
  for(const k of ['raw','restPositions','restJoints','restRotations'])assert.deepEqual(actual[k],expected[k])
})

test('the regional preview keeps the starting skin binding until release',async()=>{
  const c=await session(),blendPreview={}
  const move=()=>c.fitIdentity(false,c.s,{blendPreview})
  const initial=move(),weights=initial.skin.weights.slice()
  c.s.layers.at(-1).sources[0].weight=.95
  const preview=move(),p=preview.positions.slice()
  assert.ok(preview.skin.weights.length===weights.length&&preview.skin.weights.every((v,i)=>v===weights[i]))
  const final=c.fitIdentity(),error=distances(p,final.positions)
  assert.ok(error.rms<.001&&error.max<.005,JSON.stringify(error))
  assert.ok(final.skin.weights.some((v,i)=>v!==weights[i]))
})

test('preview follows ordered donor weights for whole body, bilateral regions and individual attributes',async()=>{
  const c=await session()
  c.s.detail={}
  for(const [region,type] of [['Whole','Both'],['Legs','Shape'],['bicep_l','Skeleton'],['spine_04','Both']]){
    const op={...layer(region,.05),type}
    c.s.layers=[op]
    await c.prepareBlend()
    const blendPreview={}
    c.fitIdentity(false,c.s,{blendPreview})
    for(const [a,b] of [[.62,.35],[0,.95],[.7,0]]){
      op.sources[0].weight=a;op.sources[1].weight=b
      const preview=c.fitIdentity(false,c.s,{blendPreview})
      const raw=preview.raw.slice(),rest=preview.restPositions.slice(),joints=preview.restJoints.slice()
      const release=c.fitIdentity()
      assert.deepEqual(release.raw,raw)
      for(const [live,exact] of [[rest,release.restPositions],[joints,release.restJoints]]){
        const error=distances(live,exact)
        assert.ok(error.max<.00001,region+' '+type+' '+JSON.stringify(error))
      }
    }
  }
})

for(const pinned of [false,true])test(`a new marker previews from ${pinned?'pinned':'fresh'} Petite without rebuilding the identity`,async()=>{
  const c=await session(),s=stateFor('asian','epic')
  if(pinned)s.targets={4:68}
  c.s=s
  c.layers=null
  const initial=c.fitIdentity()
  const displayed=initial.positions.slice()
  const op=layer('bicep_l',.66)
  if(pinned)op.anchor=Array.from(initial.raw)
  s.layers=[op]
  s.targets={}
  await c.prepareBlend()
  assert.ok(initial.positions.every((v,i)=>v===displayed[i]),'preparing the blend changed the displayed pose')
  assert.deepEqual(Array.from(c.layers.source.raw),Array.from(Float32Array.from(s.sourceRaw)))
  const revision=root.native.revision
  const live=c.fitIdentity(false,s,{blendPreview:{initial}})
  assert.equal(root.native.revision,revision)
  assert.notDeepEqual(live.raw,initial.raw)
  const p=live.positions.slice()
  const released=c.fitIdentity()
  const error=distances(p,released.positions)
  assert.ok(error.rms<.001&&error.max<.005,JSON.stringify(error))
})

test('a partial Body delta keeps the authored residual strength while dragging',async()=>{
  const c=await session()
  const m=c.fitIdentity(),positions=m.restPositions.slice()
  for(let i=0;i<positions.length;i+=3)if(positions[i+1]>1.1&&positions[i+1]<1.3)positions[i+2]+=.02
  c.file=library.fromFrame({...m,restPositions:positions})
  c.s.layers=[layer('Whole',.1)]
  c.s.bodyDelta=.35
  c.s.detail={}
  await c.prepareBlend()
  const blendPreview={}
  c.fitIdentity(false,c.s,{blendPreview})
  const revision=root.native.revision
  c.s.layers[0].sources[0].weight=.9
  const live=c.fitIdentity(false,c.s,{blendPreview}).restPositions.slice()
  assert.equal(root.native.revision,revision)
  const d=distances(live,c.fitIdentity().restPositions)
  assert.ok(d.max<.00001,JSON.stringify(d))
})
