// Move the fitted Petite rig sideways and let the skirt settle over 50 frames.
// Compare lower crease angles with the original cut for pressed and plain skirts.
import {rig} from './shape.mjs'
import {calculate,project} from '../../src/app/models.js'
import {applyPetiteFit} from '../../src/survey/petite-fit.js'
import {meshPattern} from '../../src/clothing/pattern.js'
import {addGarmentPreset} from '../../src/clothing/atelier.js'
import {garmentInput,solveGarments} from '../../src/clothing/nedo.js'
import {pleatAngle} from '../../src/clothing/pleat-physics.js'
import {mkdir,writeFile,readFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
const original=globalThis.fetch
globalThis.fetch=(path,...args)=>original(new URL(path,'http://127.0.0.1:'+(process.env.PORT||5848)),...args)
const body=await rig(),s=applyPetiteFit(project('asian')),frame=calculate(body,s)
const item=addGarmentPreset(s,'pleats'),pattern=meshPattern(item.pattern,{body,frame,item})
const {positions:cut,creases,uv}=pattern
const folds=creases.filter(([,b])=>uv[2*b+1]<.09)
const angle=(p,[a,b])=>pleatAngle(p,b-1,a+1,a,b)
const mean=a=>a.reduce((s,x)=>s+x,0)/a.length
const offsets=Array.from({length:50},(_,k)=>k<8||k>27?0:.12*Math.sin(Math.PI*(k-8)/5)*Math.sin(Math.PI*(k-8)/19)**2)
const shift=p=>offsets.map(d=>p.map((x,i)=>i%3?x:x+d))
const frames=shift(frame.positions),poses=shift(cut)
const root='output/qa/skirt-physics'
await mkdir(root,{recursive:true})
const report={}
for(const mode of ['pressed','plain']){
  if(mode==='plain')Object.assign(pattern.pleats,{press:0,stitch:0,hem:0})
  const packet=garmentInput(body,frames,[{pattern,item,poses}])
  console.log(mode,packet.input.folds?.length,packet.input.tacks?.length)
  const saved=process.argv.includes('--measure')?JSON.parse(await readFile(root+'/'+mode+'.json')):null
  const {read,stats}=saved??await solveGarments(packet,undefined,p=>{console.log('progress',Math.round(p*100))},true)
  const samples=[],p=cut.slice()
  const rows=offsets.map((offset,key)=>{
    if(saved)p.set(new Float32Array(Uint8Array.from(Buffer.from(saved.samples[key],'base64')).buffer))
    else read(0,key,p)
    assert.ok(p.every(Number.isFinite))
    samples.push(Buffer.from(p.buffer).toString('base64'))
    const error=mean(folds.map(pair=>{
      const d=angle(cut,pair)-angle(p,pair)
      return Math.abs(Math.atan2(Math.sin(d),Math.cos(d)))
    }))*180/Math.PI
    const width=mean(folds.map(([a,b])=>Math.abs(angle(p,[a,b]))))*180/Math.PI
    const lag=mean(folds.map(([,b])=>p[b*3]-cut[b*3]-offset))*1000
    const pins=Math.max(...pattern.pins.map(i=>Math.hypot(...[0,1,2].map(d=>p[3*i+d]-poses[key][3*i+d]))))
    assert.ok(pins<.001)
    return {key,error,width,lag}
  })
  report[mode]={segments:folds.length,meanDegrees:mean(rows.map(r=>r.error)),
    recoveryDegrees:mean(rows.slice(-5).map(r=>r.error)),peakLagMm:Math.max(...rows.map(r=>Math.abs(r.lag)))}
  console.log(mode,stats,'mean angle error, degrees',mean(rows.map(r=>r.error)),'peak lag, mm',Math.max(...rows.map(r=>Math.abs(r.lag))),'last five',mean(rows.slice(-5).map(r=>r.error)))
  await writeFile(root+'/'+mode+'.json',JSON.stringify({stats,rows,samples,offsets}))
}

await writeFile(root+'/comparison.json',JSON.stringify(report,null,2))
assert.ok(report.pressed.recoveryDegrees<report.plain.recoveryDegrees*.5)
assert.ok(report.pressed.peakLagMm>10)
