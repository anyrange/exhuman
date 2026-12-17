// Replay the inconsistent 2D targets made in the Chrome importer.
import {readFile,writeFile} from 'node:fs/promises'
import {rig} from './shape.mjs'
import {demoScan,buildTarget,registrationDefaults} from '../../src/conform/custom-target.js'
import {fitCustom,releaseCustomFit} from '../../src/conform/custom/index.js'
const path='output/qa/custom-'+(process.env.PORT||5848)+'/camera/'
const {viewports}=JSON.parse(await readFile(path+'body.json'))
const b=await rig()
const mesh=await demoScan(b)
const t=buildTarget(b,mesh,null,registrationDefaults())
const results=[]
try{
  for(const joint2D of [0,1,10,100,1000,10000]){
    const {diagnostics:d}=await fitCustom(b,t.positionsCm,t.triangles,{variant:'combined',viewports,cameraSettings:{joint2D}})
    const value={joint2D,ndc:d.camera.reconstructed.rmsNdc,initial:d.camera.initial.rmsNdc,mm:d.reconstructed.rmsMm}
    console.log(value)
    results.push(value)
  }
}finally{
  await releaseCustomFit(b)
  await writeFile(path+'weights.json',JSON.stringify(results,null,2))
}
