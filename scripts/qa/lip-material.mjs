// Synthetic chart only. Run against the local Vite dev server.
import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import {mkdir,writeFile} from 'node:fs/promises'
import {studio} from './material-mode.mjs'
const url=process.env.HUMANOIT_URL||'http://127.0.0.1:5848/'
const out=process.env.LIP_PROOF
if(out)await mkdir(out,{recursive:true})
const browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']})
try{
  const page=await browser.newPage({viewport:{width:1160,height:780},deviceScaleFactor:1})
  page.setDefaultTimeout(90000)
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{
    if(/SHADER ERROR|Shader Error|VALIDATE_STATUS|INVALID_|too many textures/i.test(m.text()))errors.push(m.text())
  })
  await page.goto(url+'face-lab.html?motion=off')
  await page.waitForFunction(()=>!!window.faceStudio)
  await page.addStyleTag({content:'.viewport{position:fixed!important;inset:0 auto auto 0!important;width:464px!important;height:290px!important}'})
  await page.waitForFunction(()=>faceStudio.stage.canvas.clientWidth===464)
  const result=await page.evaluate(async save=>{
    const {stage:s}=faceStudio,{packLipMap}=await import('/src/lips/map.js')
    const gl=s.canvas.getContext('webgl2'),head={preset:'neutral'}
    Object.assign(s.view,{yaw:0,pitch:0,roll:0,x:0,y:66,height:42})
    const base={...faceStudio.document.look,lipTint:82,lipFeather:18,lipCorners:28,lipFine:82,lipGloss:64,portraitScatter:40}
    const pictures={},pixels={}
    function render(name,settings={},expression={}){
      s.fit({head:{...head,expression},look:{...base,...settings}})
      s.render()
      const data=new Uint8Array(gl.drawingBufferWidth*gl.drawingBufferHeight*4)
      gl.readPixels(0,0,gl.drawingBufferWidth,gl.drawingBufferHeight,gl.RGBA,gl.UNSIGNED_BYTE,data)
      if(gl.getError())throw Error('WebGL readback failed')
      if(save)pictures[name]=s.canvas.toDataURL()
      pixels[name]=data
    }
    function map(channels){
      const bytes=new Uint8Array(512*256*4)
      for(let y=0,k=0;y<256;y++)for(let x=0;x<512;x++,k+=4){
        const u=x/512,v=(y%128)/128
        const w=Math.sin(v*Math.PI)*Math.sin(u*Math.PI)
        const fold=Math.sin(96*u+Math.sin(16*v+u)+.2*v)
        bytes[k]=128+(channels.includes('r')?110*fold*w:0)
        bytes[k+1]=128+(channels.includes('g')?90*w*(x<256?1:-1):0)
        bytes[k+2]=128+(channels.includes('b')?85*w:0)
        bytes[k+3]=channels.includes('a')?255*w:0
      }
      return packLipMap(bytes,'photo')
    }
    render('original')
    for(const ch of ['neutral','r','g','b','a'])render(ch,{lipMap:map(ch==='neutral'?'':ch)})
    const lipMap=map('rgba')
    render('off',{lipMap,lipMapStrength:0})
    render('lower',{lipMap:map(''),lipLowerMix:100,lipLowerColor:'#f5a68c'})
    render('combined',{lipMap})
    render('smile',{lipMap,portraitAngle:42},{smile:.52})
    render('restore')
    const changed=(a,b)=>pixels[a].reduce((n,v,i)=>n+(v!==pixels[b][i]),0)
    return {pictures,units:gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS),
      restore:changed('original','restore'),off:changed('neutral','off'),
      channels:Object.fromEntries(['r','g','b','a','lower','combined','smile'].map(ch=>[ch,changed(ch,'neutral')]))}
  },!!out)
  const {pictures,...summary}=result
  console.log(summary)
  if(out)for(const [name,url] of Object.entries(pictures))await writeFile(out+'/'+name+'.png',Buffer.from(url.split(',')[1],'base64'))
  assert.deepEqual(errors,[])
  assert.equal(summary.restore,0)
  assert.equal(summary.off,0)
  for(const [name,count] of Object.entries(summary.channels))assert.ok(count>100,name+' must affect the rendered lips')
  // Exercise the second shader configuration and UV exporter on a character
  // character. Test the separate albedo, roughness and normal outputs.
  await page.goto(url+'editor.html?qa=1&preset=ue:Ada&tab=Face&motion=off&focus=head')
  await page.waitForFunction(()=>window.forma?.model&&!forma.loading&&document.documentElement.dataset.ready==='true')
  await studio(page)
  const bake=await page.evaluate(async()=>{
    const {packLipMap}=await import('/src/lips/map.js')
    const {exportGeometry,bakeOutfit}=await import('/src/studio/bake.js')
    const {stage,s}=forma,{figure,renderer}=stage,{surface}=figure
    const gl=renderer.getContext()
    const bytes=new Uint8Array(512*256*4)
    for(let i=0;i<bytes.length;i+=4){
      bytes[i]=Math.round(128+108*Math.sin((i/4%512)*.16))
      bytes[i+1]=201
      bytes[i+2]=35
      bytes[i+3]=160
    }
    const geometry=exportGeometry(figure)
    function maps(lipMap){
      surface.update({...s.look,shade:'studio',lipMap,lipFine:85,lipMapStrength:100})
      stage.render()
      return bakeOutfit(stage,geometry,512,{tile:0}).maps
    }
    try{
      const before=maps(null),after=maps(packLipMap(bytes,'generated'))
      if(gl.getError())throw Error('WebGL bake failed')
      return {changed:before.slice(0,3).map((a,k)=>a.reduce((n,v,i)=>n+(v!==after[k][i]),0))}
    }finally{geometry.dispose()}
  })
  console.log(bake)
  assert.deepEqual(errors,[])
  for(const count of bake.changed)assert.ok(count>10,'Expected personalized detail in all three baked maps')
}finally{await browser.close()}
