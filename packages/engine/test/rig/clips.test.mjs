import test from 'node:test'
import assert from 'node:assert/strict'
import {Bone,BufferGeometry,Float32BufferAttribute,Mesh} from 'three'
import {clipTracks,expressionWeights,keyFrames,parentsAmong} from '../../src/rig/clips.ts'

test('left out keys stay within the limit of the line between their neighbours',()=>{
  const times=Array.from({length:91},(_,i)=>i/30),data=Float32Array.from(times,t=>Math.sin(t))
  const keys=keyFrames(data,1,times,.002)
  assert.equal(keys[0],0)
  assert.equal(keys.at(-1),90)
  assert.ok(keys.length<45,keys.length+' keys')
  for(let k=1;k<keys.length;k++)for(let i=keys[k-1];i<=keys[k];i++){
    const t=(times[i]-times[keys[k-1]])/(times[keys[k]]-times[keys[k-1]])
    assert.ok(Math.abs(data[i]-(data[keys[k-1]]*(1-t)+data[keys[k]]*t))<=.002+1e-6)
  }
  assert.deepEqual(keyFrames(new Float32Array(91).fill(2),1,times,.002),[0,90])
})

test('expression weights give back the blendshapes a face was mixed from, within 0 and 1',()=>{
  const controls=['a','b','c','d']
  const weigh=expressionWeights(controls,[{name:'x',channels:{a:1,b:1}},{name:'y',channels:{b:.5,c:1}},{name:'z',channels:{d:1}}])
  const [x,y,z]=weigh([.5,.75,.5,0],new Float32Array(3))
  assert.ok(Math.abs(x-.5)<1e-3&&Math.abs(y-.5)<1e-3&&z===0)
  assert.deepEqual([...weigh([0,0,0,3],new Float32Array(3))],[0,0,1])
  assert.deepEqual([...weigh([0,0,0,0],new Float32Array(3).fill(1))],[0,0,0])
})

function skeleton(){
  const root=new Bone(),helper=new Bone(),tip=new Bone()
  root.add(helper)
  helper.add(tip)
  return {root,tip}
}

test('a bone hangs from its nearest kept ancestor',()=>{
  const {root,tip}=skeleton()
  assert.deepEqual([...parentsAmong([root,tip])],[-1,0])
})

test('tracks lift the root, skip what rests and drive blendshapes by name',()=>{
  const {root,tip}=skeleton()
  const times=Float32Array.from([0,.5,1]),joints=new Float32Array(3*2*10),raw=new Float32Array(3*263)
  for(let f=0;f<3;f++){
    joints.set([0,1,0, 0,0,0,1, 1,1,1],20*f)
    joints.set([0,.1*f,0, 0,0,0,1, 1,1,1],20*f+10)
    raw[263*f]=f/2
  }
  const geometry=new BufferGeometry()
  const shape=name=>Object.assign(new Float32BufferAttribute([0,0,0],3),{name})
  geometry.morphAttributes.position=[shape('other'),shape('smile')]
  const face=new Mesh(geometry)
  const [clip]=clipTracks([{name:'nod',times,joints,raw}],[root,tip],
    {lift:.05,faces:[face],names:['smile'],weigh:(row,out)=>(out[0]=row[0],out)})
  assert.equal(clip.duration,1)
  const track=name=>clip.tracks.find(t=>t.name===name)
  assert.ok([...track(root.uuid+'.position').values].every((v,i)=>i%3!==1||Math.abs(v-1.05)<1e-6))
  assert.equal(track(root.uuid+'.quaternion'),undefined)
  assert.equal(track(tip.uuid+'.position').times.length,2)
  assert.deepEqual([...track(face.uuid+'.morphTargetInfluences').values],[0,0,0,1])
})
