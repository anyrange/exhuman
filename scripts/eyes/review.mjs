import {chromium} from 'playwright-core'
import {mkdirSync,writeFileSync} from 'node:fs'

const dest='output/playwright/eyes/'+(process.argv[2]||'current')
mkdirSync(dest,{recursive:true})
const browser=await chromium.launch({channel:'chrome'})
try{
  const page=await browser.newPage({viewport:{width:1430,height:620}})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  await page.goto((process.env.HUMANOIT_URL||'http://127.0.0.1:5848')+'/face-lab.html')
  await page.waitForFunction(()=>!!window.faceStudio)
  const shots={
    pair:{height:53,y:-10},neutral:{height:26,y:-7,x:-32,preset:'neutral'},profile:{height:33,x:23,yaw:1.14},macro:{height:23,x:-32},quarter:{height:26,x:-7,yaw:.48},
    blue:{height:24,x:-33,preset:'ue:Aera',look:{eyeColor:'#4682b4',eyePupil:26}},
    gaze:{expression:{lookX:.74,lookY:-.17}},
    blink:{expression:{blink:1}},half:{expression:{blink:.52}},
    dark:{look:{eyeColor:'#2e1915',eyeIris:93,eyePupil:59}},
    face:{height:208,y:14},small:{look:{eyePupil:0,eyeIris:0,eyeColor:'#648a75'}},
    wide:{expression:{widen:.8},look:{eyeIris:100,eyePupil:100}},
    clay:{clay:true}
  }
  for(const [key,settings] of Object.entries(shots)){
    if(process.argv[3]&&!process.argv.slice(3).includes(key))continue
    const png=await page.evaluate(({height=40,x=0,y=-7,yaw=0,expression={},preset='ue:Aoi',look,clay=false})=>{
      const {stage,document:doc}=window.faceStudio
      Object.assign(doc.head,{preset,expression})
      Object.assign(doc.look,look)
      Object.assign(stage.view,{height,x,y,yaw})
      stage.fit(doc,'',clay)
      stage.render()
      return stage.canvas.toDataURL()
    },settings)
    if(errors.length)throw Error(errors.join('\n'))
    writeFileSync(dest+'/'+key+'.png',Buffer.from(png.split(',')[1],'base64'))
  }
}finally{await browser.close()}
