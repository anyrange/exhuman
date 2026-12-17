import test from 'node:test'
import assert from 'node:assert/strict'
import {shinDisplacement,shinGain} from '../../src/epic/shin.js'
import {localControls} from '../../src/epic/sculpt.js'
import {activeDetail} from '../../src/epic/breasts.js'

test('shin definition is bounded, opt-in, and follows the body sculpt switch',()=>{
  assert.deepEqual(localControls.find(c=>c[0]==='shinDefinition').slice(2),[0,100])
  for(const v of [undefined,null,NaN,Infinity,-50,'75'])assert.equal(shinGain({shinDefinition:v}),0)
  const detail={shinDefinition:75}
  assert.equal(shinGain(activeDetail({custom:true,detail})),.75)
  assert.equal(shinGain(activeDetail({custom:false,detail})),0)
  assert.equal(shinGain({shinDefinition:120}),1)
})

test('the shin has two shallow transitions and leaves the knee, calf and foot alone',()=>{
  const sample=(degrees,y=.23,g=1)=>shinDisplacement(y,Math.sin(degrees*Math.PI/180),Math.cos(degrees*Math.PI/180),g)
  const outer=sample(46),inner=sample(-45)
  assert.ok(outer<-.0008&&inner<-.0006)
  assert.ok(sample(25)>0&&sample(61)>0)
  assert.equal(sample(46,.23,.5),outer*.5)
  for(let a=-180;a<180;a+=5){
    assert.equal(sample(a,.23,0),0)
    for(const y of [.03,.1,.43,.5])assert.equal(sample(a,y),0)
    for(let j=0;j<40;j++){
      const delta=sample(a,.11+j*.008)
      assert.ok(Math.abs(delta)<.0025)
      if(Math.abs(a)>90)assert.equal(delta,0)
    }
  }
})
