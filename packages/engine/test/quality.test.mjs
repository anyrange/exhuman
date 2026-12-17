import assert from 'node:assert/strict'
import test from 'node:test'
import {profileNames,qualitySet,isBuiltIn,currentQuality,changeProfile,verifiedQuality,renderDimensions} from '../src/studio/quality.js'
test('Creator profiles carry their viewport and post process defaults',()=>{
 const q=qualitySet()
 assert.equal(currentQuality(q).name,'Epic')
 assert.deepEqual(profileNames,['Epic','High','Medium'])
 for(let i=0;i<3;i++){
 const p=changeProfile(q,'select',i)
 assert.ok(isBuiltIn(i))
 assert.equal(Object.keys(p.flags).length,11)
 assert.equal(Object.keys(p.post).length,12)
 assert.equal(p.flags.PreviewScreenPercentage,[100,70,50][i])
 assert.equal(p.flags.bSubsurfaceScattering,i!==2)
 assert.equal(p.flags.bLumenGlobalIllumination,i===0)
 assert.equal(p.post.AutoExposureMethod,'Manual')
 assert.equal(p.post.PathTracingMaxBounces,4)
 assert.equal(p.post.BloomIntensity,0)
 }
})
test('Add and clone generate the same unique suffixes, reset and removal preserve unrelated values',()=>{
 const q=qualitySet()
 q.profiles[0].post.AutoExposureBias=.72
 assert.equal(changeProfile(q,'clone').name,'Epic_Clone')
 assert.equal(currentQuality(q).post.AutoExposureBias,.72)
 currentQuality(q).post.AutoExposureBias=1.3
 assert.throws(()=>changeProfile(q,'rename','High'))
 assert.equal(currentQuality(q).name,'Epic_Clone')
 changeProfile(q,'select',0)
 assert.equal(currentQuality(q).post.AutoExposureBias,.72)
 assert.equal(changeProfile(q,'clone').name,'Epic_Clone_1')
 changeProfile(q,'rename','Outside')
 assert.equal(changeProfile(q,'add').name,'NewProfile')
 assert.equal(changeProfile(q,'add').name,'NewProfile_1')
 assert.deepEqual(currentQuality(q).flags,qualitySet().profiles[2].flags)
 assert.equal(changeProfile(q,'remove').name,'Epic')
 assert.throws(()=>changeProfile(q,'remove'))
 assert.deepEqual(changeProfile(q,'reset'),currentQuality(qualitySet()))
 assert.equal(q.profiles[3].post.AutoExposureBias,1.3)
 assert.deepEqual(q,verifiedQuality(JSON.parse(JSON.stringify(q))))
})
test('Stale profile indices and invalid input cannot request unbounded framebuffers',()=>{
 const q=qualitySet()
 q.selected=77
 q.profiles[0].flags.PreviewScreenPercentage=100000
 const checked=verifiedQuality(q)
 const p=currentQuality(checked)
 assert.equal(checked.selected,0)
 assert.equal(p.flags.PreviewScreenPercentage,400)
 const [w,h]=renderDimensions(1920,1080,p,4096)
 assert.ok(w*h<=10010000&&w<=4096)
 assert.deepEqual(renderDimensions(1920,1080,p,4096,true),[1920,1080])
 p.flags.bPreviewingScreenPercentage=false
 assert.deepEqual(renderDimensions(1920,1080,p,4096),[1920,1080])
 p.post.BloomIntensity='bad'
 assert.throws(()=>verifiedQuality(checked))
 assert.equal(currentQuality(verifiedQuality({...q,studio:true})),null)
})
