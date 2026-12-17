import test from 'node:test'
import assert from 'node:assert/strict'
import {settings,style,validateGroom,accentMask,N,stride} from '../../src/hair-studio/curves.js'
import {strands} from '../../src/hair-studio/render.js'
const put=(op,id,w)=>({op,t:.5,delta:[0,0,0],hits:[[id,w]]})
const defaults={...settings('bob'),density:4}
const painted={...defaults,edits:[put('Tint',1,.5),put('Tint',1,.5),put('Untint',1,.5),put('Tint',0,1)],accent:'#cf4817'}

test('editable tint and erasure accumulate per guide without changing the pose',()=>{
  validateGroom(defaults,false)
  validateGroom(painted,false)
  assert.equal(accentMask(defaults)[0],0)
  assert.deepEqual([...accentMask(painted).slice(0,3)],[1,.375,0])
  for(const accent of ['red','#fff','#AB123Z',false,{}])assert.throws(()=>validateGroom({...painted,accent},false))
  for(const [id,w] of [[480,.5],[3,2],[-1,1]])assert.throws(()=>validateGroom({...painted,edits:[put('Tint',id,w)]},false))
  const base={src:new Float32Array(2*stride)}
  const roots=new Float32Array(6)
  const a=style(base,defaults,roots),b=style(base,painted,roots)
  assert.deepEqual(a,b)
})

test('guide-linked followers use the accent at different densities and stay monochrome in clay view',()=>{
  const src=new Float32Array(stride*2),fibers=new Float32Array(stride*4)
  const base={src,fibers,links:Uint16Array.of(1,0,0,1)}
  const styled=style(base,painted,new Float32Array(6))
  for(const density of [4,2]){
    const groom={...painted,density},view=strands(base,styled,groom)
    try{
      const attr=view.mesh.geometry.getAttribute('accentWeight')
      assert.equal(attr.count,density*2*N)
      for(let i=0;i<density;i++)for(let k=0;k<2*N;k++){
        const expected=view.fibers.ids[i]===0?1:.375
        assert.ok(Math.abs(attr.getX(i*2*N+k)-expected)<.004)
      }
      const look={groom,hairColor:'#000000',shade:'studio'}
      view.update(look)
      const {accent,tint}=view.mesh.material.uniforms
      assert.equal('#'+accent.value.getHexString(),painted.accent)
      view.update({...look,shade:'clay'})
      assert.ok(accent.value.equals(tint.value))
    }finally{view.dispose()}
  }
})
