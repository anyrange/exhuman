import test from 'node:test'
import assert from 'node:assert/strict'
import {indentation,createPressurePreview} from '../../src/clothing/contact.js'

const band={type:'ribbon',width:25,depth:6,ratio:88,stiffness:50}
const depthMM=(changes,softness=1)=>1000*indentation({...band,...changes},softness)
function close(actual,expected,tolerance,label){
  assert.ok(Math.abs(actual-expected)<=tolerance,`${label}: got ${actual}, expected ${expected} ± ${tolerance}`)
}

test('Slack bands, rigid tissue and disabled elastic produce no indentation',()=>{
  for(const changes of [{ratio:100},{ratio:120},{stiffness:0},{stiffness:-1},{width:0},{depth:0}]){
    assert.equal(depthMM(changes),0,JSON.stringify(changes))
  }
  for(const softness of [0,-1])assert.equal(depthMM({},softness),0)
  const slight=depthMM({ratio:99.999999})
  assert.ok(slight>0&&slight<.000001)
})

test('Tightening a band gives diminishing travel, with a distinct response for weak elastic',()=>{
  // Measured in mm on the public API, with enough precision to detect changes in curvature.
  for(const [stiffness,samples] of [
    [5,[.03571,.39401,.62011,1.28023,1.86559]],
    [50,[.34773,2.95800,3.98453,5.45569,5.85520]]
  ]){
    const ratios=[99,88,80,50,10]
    ratios.forEach((ratio,i)=>close(depthMM({ratio,stiffness}),samples[i],.0001,`ratio ${ratio}, stiffness ${stiffness}`))
  }
  const mild=depthMM({ratio:90}),medium=depthMM({ratio:80}),tight=depthMM({ratio:70})
  assert.ok(mild<medium&&medium<tight&&tight-medium<medium-mild)
  const floor=depthMM({ratio:1,stiffness:1})
  close(floor,4.17102,.0001,'very short relaxed band')
  for(const ratio of [0,-10])assert.equal(depthMM({ratio,stiffness:1}),floor)
})

test('Soft tissue yields progressively up to the depth or narrow trim limit',()=>{
  for(const [width,depth,limit] of [[80,15,15],[10,15,3.2],[1,1,.32],[25,.5,.5]]){
    let previous=0
    for(const softness of [.01,.1,.5,1,2,10,100]){
      const travel=depthMM({width,depth},softness)
      assert.ok(travel>previous&&travel<=limit+1e-10,`${width} mm band, softness ${softness}: ${travel} mm`)
      previous=travel
    }
    close(previous,limit,.0001,'saturated travel in mm')
  }
})

test('Fitted bands release over a smaller clearance than drafted garments',()=>{
  for(const type of ['stocking','ribbon','skirt','custom']){
    const offsets=['stocking','ribbon'].includes(type)?[1,2,3,4,5]:[5,7.5,10,12.5,15]
    const response=offsets.map(offset=>depthMM({type,offset}))
    assert.equal(response[0],depthMM({type}))
    assert.ok(response.every((v,i)=>!i||v<response[i-1]))
    close(response[2],1.72777,.0001,`${type} at half clearance`)
    assert.equal(response[4],0)
    assert.equal(depthMM({type,offset:50}),0)
  }
})

// The two faces share edge 1–2. The second has three times the first's area.
const patch=new Float32Array([0,0,0, .01,0,0, 0,.01,0, .02,.02,0])
const faces=new Uint32Array([0,1,2, 2,1,3])
function render(surface,indices,load,preview=createPressurePreview()){
  const traction=preview.begin(surface,indices)
  if(typeof load==='number')traction.fill(load)
  else traction.set(load)
  const output=new Float32Array(surface.length/3)
  preview.display(surface,indices,output)
  return output
}
function checkMap(actual,expected){
  assert.equal(actual.length,expected.length)
  actual.forEach((value,i)=>{
    assert.ok(value>=0&&value<=1,`pressure at vertex ${i} was ${value}`)
    close(value,expected[i],1e-6,`pressure at vertex ${i}`)
  })
}

test('Uniform loads give the same bounded intensity across mesh scales and triangulations',()=>{
  const flipped=new Uint16Array([0,1,3, 0,3,2])
  for(const scale of [.001,1,100]){
    const surface=patch.map(v=>v*scale)
    for(const indices of [faces,flipped]){
      for(const [load,intensity] of [[-1,0],[0,0],[.001,.0119283],[.05,.4511884],[.5,.9975212],[100,1]]){
        checkMap(render(surface,indices,load),Array(4).fill(intensity))
      }
    }
  }
})

test('The pressure of each face follows its average load and shared vertices weight faces by area',()=>{
  // Compare to independently loaded uniform patches to keep display compression out of the geometry check.
  const uniform=load=>render(patch,faces,load)[0]
  const small=uniform(.03),large=uniform(.07),shared=uniform(.06)
  const mixed=[.06,.01,.02,.18]
  checkMap(render(patch,faces,mixed),[small,shared,shared,large])
  checkMap(render(patch,faces,[.09,0,0,0]),[small,uniform(.0075),uniform(.0075),0])
  checkMap(render(patch,faces,[0,0,0,.09]),[0,uniform(.0225),uniform(.0225),small])
})

test('Rigid motion, reversed winding and face order preserve asymmetric contact',()=>{
  const load=[.12,.02,.01,.03]
  const reference=render(patch,faces,load)
  const upright=new Float32Array([.5,0,0, .5,0,.01, .5,.01,0, .5,.02,.02])
  for(const surface of [patch,upright]){
    for(const t of [[2,1,0,3,1,2],[2,1,3,0,1,2],[1,2,0,1,3,2]]){
      checkMap(render(surface,new Uint32Array(t),load),reference)
    }
  }
})

test('Isolated vertices, coincident disconnected faces and collapsed triangles cannot spread load',()=>{
  const surface=new Float32Array([0,0,0, .01,0,0, 0,.01,0, .02,0,0, 0,0,0, .01,0,0, 0,.01,0, 0,0,1])
  const t=new Uint32Array([0,1,2, 0,1,3, 2,2,3, 4,5,6])
  const level=render(patch,faces,.05)[0]
  checkMap(render(surface,t,[.05,.05,.05,100,0,0,0,100]),[level,level,level,0,0,0,0,0])
  checkMap(render(surface,new Uint32Array(),1),Array(8).fill(0))
  checkMap(render(new Float32Array(12),faces,1),[0,0,0,0])
})

test('Display retains stronger existing pressure and repeated projection never accumulates it',()=>{
  const preview=createPressurePreview()
  preview.begin(patch,faces).set([.15,0,0,0])
  const output=new Float32Array([.1,.8,0,.4])
  for(let i=0;i<2;i++){
    preview.display(patch,faces,output)
    checkMap(output,[.4511884,.8,.139292,.4])
  }
})

test('Preview resets traction on reuse and follows changed positions, connectivity and buffer sizes',()=>{
  const preview=createPressurePreview()
  const first=preview.begin(patch,faces)
  first.fill(.5)
  const output=new Float32Array(4)
  preview.display(patch,faces,output)
  assert.ok(output.every(v=>v>0))
  assert.equal(preview.begin(patch,faces),first)
  assert.deepEqual(first,new Float32Array(4))
  output.fill(0)
  preview.display(patch,faces,output)
  assert.deepEqual(output,new Float32Array(4))

  const square=patch.slice()
  square.set([.01,.01,0],9)
  const flipped=new Uint32Array([0,1,3,0,3,2])
  const single=faces.subarray(0,3)
  const triangle=patch.subarray(0,9)
  const load=[.15,0,0,0]
  for(const [surface,t] of [[patch,faces],[square,faces],[square,flipped],[square,single],[triangle,single],[patch,faces]]){
    const values=load.slice(0,surface.length/3)
    checkMap(render(surface,t,values,preview),render(surface,t,values))
  }
})
