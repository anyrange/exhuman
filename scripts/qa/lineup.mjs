import {chromium} from 'playwright-core'
import {mkdir} from 'node:fs/promises'
const [out='views',source='[{"key":"asian"}]',angles='[0,0.68,1.571,3.14159]',focus='full']=process.argv.slice(2)
const browser=await chromium.launch({channel:'chrome',headless:true})
try{
  const w=focus==='full'?408:456,h=focus==='full'?826:570
  const page=await browser.newPage({viewport:{width:w,height:h},deviceScaleFactor:1})
  page.on('pageerror',e=>console.error(e))
  await page.goto('http://127.0.0.1:5848/lab.html')
  await page.waitForFunction(()=>window.review!==undefined)
  const views=JSON.parse(angles),tests=JSON.parse(source)
  const frames=await page.evaluate(({views,tests,focus})=>{
    const {v,b,show}=window.review
    const frames=[]
    for(const {key='asian',look={},...s} of tests){
      const m=show(key,s,look)
      const h=v.figure.geometry.boundingBox.max.y
      let center=[0,h*.50,0],size=h*1.11
      if(focus==='arms'){center=[0,h*.695,0];size=.87}
      if(focus==='upper'){center=[0,h*.796,0];size=.77}
      if(focus==='shoulders'){center=[0,h*.782,0];size=.598}
      if(focus==='lower'){center=[0,h*.235,0];size=h*.525}
      if(focus==='feet'){center=[0,.128,.053];size=.569}
      const d=size/(2*Math.tan(v.camera.fov*Math.PI/360))
      for(const angle of views){
        v.orbit.target.set(...center)
        v.camera.position.set(d*Math.sin(angle),center[1]+d*.032,center[2]+Math.cos(angle)*d)
        v.orbit.update();v.render()
        frames.push([v.renderer.domElement.toDataURL('image/png'),document.querySelector('#view').style.background])
      }
    }
    return frames
  },{views,tests,focus})
  const board=await browser.newPage({viewport:{width:w*views.length,height:h*tests.length}})
  await board.setContent('<body style="margin:0;display:grid;grid-template-columns:repeat('+views.length+',1fr)">'+frames.map(([url,bg])=>'<img width="'+w+'" height="'+h+'" style="background:'+bg+'" src="'+url+'">').join('')+'</body>')
  await mkdir('output/playwright',{recursive:true})
  await board.screenshot({path:'output/playwright/'+out+'.jpg',quality:94})
}finally{await browser.close()}
