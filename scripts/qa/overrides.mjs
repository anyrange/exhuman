import {exportTextureSize} from './settings-controls.mjs'
import {chromium} from 'playwright-core'
import {mkdir,writeFile,readFile} from 'node:fs/promises'
import {unzipSync} from 'fflate'
import assert from 'node:assert/strict'
const port=process.env.PORT||5848,root='http://127.0.0.1:'+port+'/'
const out='./output/qa/overrides-'+port+'/'
await mkdir(out,{recursive:true})
const browser=await chromium.launch({headless:true,channel:'chrome'})
const url=root+'?qa=1&preset=ue:Ada&tab=Style&tool=Textures&focus=head&motion=off'
const report={errors:[],tests:[]}
const open=async()=>{
 const page=await browser.newPage({acceptDownloads:true,viewport:{width:1440,height:900}})
 page.setDefaultTimeout(38000)
 page.on('pageerror',e=>{console.error(e);report.errors.push(e.message)})
 page.on('console',m=>{if(m.type()==='error'){console.error(m.text());report.errors.push(m.text())}})
 await page.goto(url);await ready(page)
 return page
}
const btn=(p,name)=>p.getByRole('button',{name,exact:true})
const ready=page=>page.waitForFunction(()=>window.forma&&!forma.loading&&document.documentElement.dataset.ready==='true')
const upload=async(p,label,file)=>{
  const pending=p.waitForEvent('filechooser')
  await btn(p,label).click()
  await (await pending).setFiles(file)
  await ready(p)
}
async function save(page,label){
 const download=page.waitForEvent('download')
 await btn(page,'Export').click()
 await exportTextureSize(page,'512')
 await page.locator('.action-row').filter({has:page.getByText(label,{exact:true})}).click()
 const d=await download,file=out+d.suggestedFilename()
 await d.saveAs(file);await ready(page)
 return file
}
async function snapshot(p,name){
  const x=await p.evaluate(()=>{
    const {stage,s}=forma,{mesh,surface}=stage.figure
    stage.render()
    const gl=stage.renderer.getContext()
    const canvas=gl.canvas,w=canvas.width,h=canvas.height
    const sample=new Uint8Array(4*48*48)
    gl.readPixels(Math.floor(.45*w)-24,Math.floor(.49*h)-24,48,48,gl.RGBA,gl.UNSIGNED_BYTE,sample)
    const rgb=[0,1,2].map(i=>sample.filter((_,j)=>j%4===i).reduce((a,b)=>a+b,0)/(48*48))
    return {rgb,count:mesh.geometry.attributes.position.count,attachments:Object.keys(s.attachments),
      face:surface.uniforms.customFace.value.toArray(),body:surface.uniforms.customBody.value.toArray(),
      ao:surface.uniforms.customAO.value.toArray(),enabled:surface.overrides.enabled,err:gl.getError()}
  })
  assert.equal(x.err,0)
  report.tests.push({name,...x})
  console.log(name,x.count,x.rgb.map(Math.round).join(' '))
  return x
}
const swatch=async(p,color)=>({name:'test-'+color+'.png',mimeType:'image/png',buffer:Buffer.from(await p.evaluate(c=>{
 const canvas=document.createElement('canvas');canvas.width=canvas.height=128
 const g=canvas.getContext('2d');g.fillStyle='#'+c;g.fillRect(0,0,128,128)
 return canvas.toDataURL().split(',')[1]
},color),'base64')})
const dist=(a,b)=>Math.hypot(...a.rgb.map((x,i)=>x-b.rgb[i]))
const page=await open()
try{
 const before=await snapshot(page,'start')
 await upload(page,'Choose body base color',await swatch(page,'33ff44'))
 const body=await snapshot(page,'body only')
 assert.equal(body.count,56742)
 assert.ok(dist(body,before)<5)
 await upload(page,'Choose face base color',await swatch(page,'3355ff'))
 const face=await snapshot(page,'face')
 assert.ok(dist(face,before)>40)
 await btn(page,'Undo (⌘Z)').click();await ready(page)
 assert.ok(dist(await snapshot(page,'undo'),body)<1)
 await btn(page,'Redo (⇧⌘Z)').click();await ready(page)
 assert.ok(dist(await snapshot(page,'redo'),face)<1)
 for(const region of ['face','body'])for(const [key,c] of [['normal','8080ff'],['roughness','999999'],['cavity','eeeeee'],['occlusion','e0e0e0']])
    await upload(page,'Choose '+region+' '+key,await swatch(page,c))
 const all=await snapshot(page,'all five channels on both surfaces')
 assert.deepEqual(all.face,[1,1,1,1]);assert.deepEqual(all.body,[1,1,1,1]);assert.deepEqual(all.ao,[1,1])
 const maps=await save(page,'Material maps')
 const files=unzipSync(await readFile(maps))
 const colors={}
 for(const name of ['Face/BaseColor.1001.png','Body/BaseColor.1002.png']){
  assert.ok(files[name])
  colors[name]=await page.evaluate(async encoded=>{
    const b=await (await fetch('data:image/png;base64,'+encoded)).blob()
    const im=await createImageBitmap(b)
    const c=document.createElement('canvas');c.width=im.width;c.height=im.height
    const g=c.getContext('2d');g.drawImage(im,0,0);im.close()
    const data=g.getImageData(0,0,c.width,c.height).data
    let blue=0,green=0
    for(let i=0;i<data.length;i+=4){if(data[i+2]>200&&data[i+1]<120)blue++;if(data[i+1]>200&&data[i]<120)green++}
    return {green,blue}
  },Buffer.from(files[name]).toString('base64'))
 }
 report.colors=colors
 assert.ok(colors['Face/BaseColor.1001.png'].blue>80000&&colors['Face/BaseColor.1001.png'].green===0)
 assert.ok(colors['Body/BaseColor.1002.png'].green>20000&&colors['Body/BaseColor.1002.png'].blue===0)
 const project=await save(page,'Editable project')
 const fresh=await open()
 await upload(fresh,'Import',project)
 const restored=await snapshot(fresh,'fresh session')
 assert.deepEqual(restored.face,all.face);assert.deepEqual(restored.body,all.body)
 assert.equal(restored.attachments.length,10)
 assert.ok(dist(restored,all)<1,'The restored project should render the same close-up')
 await page.locator('label.toggle').filter({hasText:'Enable texture overrides'}).locator('.tlabel').click()
 const disabled=await snapshot(page,'disabled')
 assert.ok(dist(disabled,before)<1)
 await btn(page,'Clear 10 maps').click();await ready(page)
 assert.equal((await snapshot(page,'clear')).attachments.length,0)
 assert.deepEqual(report.errors,[])
}catch(e){
 console.error(e.stack);report.error=e.message;process.exitCode=1
 await page.screenshot({path:out+'failure.png'})
}finally{
 await writeFile(out+'checks.json',JSON.stringify(report,null,2))
 await browser.close()
}
