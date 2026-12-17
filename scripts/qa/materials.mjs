import {exportTextureSize} from './settings-controls.mjs'
import {chromium} from 'playwright-core'
import {mkdir,writeFile,readFile} from 'node:fs/promises'
import {unzipSync} from 'fflate'
import assert from 'node:assert/strict'
const port=process.env.PORT||5848,res=Number(process.env.RES||1024)
const out='./output/qa/materials-'+port+'/'
await mkdir(out,{recursive:true})
const browser=await chromium.launch({headless:true,channel:'chrome'})
const url='http://127.0.0.1:'+port+'/?qa=1&preset=ue:Ada&tab=Style&tool=Materials&focus=head&motion=off'
const page=await browser.newPage({acceptDownloads:true,viewport:{width:1460,height:920}})
page.setDefaultTimeout(45000)
const btn=name=>page.getByRole('button',{name,exact:true})
const ready=()=>page.waitForFunction(()=>window.forma&&!forma.loading&&document.documentElement.dataset.ready==='true')
const report={errors:[],files:[]}
page.on('pageerror',e=>{console.error(e);report.errors.push(e.message)})
page.on('console',m=>{if(m.type()==='error'){console.error(m.text());report.errors.push(m.text())}})
async function get(label,kind){
  await btn('Export').click()
  await exportTextureSize(page,String(res))
  const pending=page.waitForEvent('download')
  await page.locator('.action-row').filter({has:page.getByText(label,{exact:true})}).click()
  const d=await pending,filename=out+d.suggestedFilename()
  await d.saveAs(filename)
  await ready()
  console.log(label,filename)
  const files=unzipSync(await readFile(filename))
  const {tiles}=JSON.parse(new TextDecoder().decode(files['materials.json']))
  assert.equal(tiles.length,kind==='face'?1:2)
  for(const entry of tiles){
    assert.equal(entry.width,res);assert.equal(entry.height,res)
    for(const [key,item] of Object.entries(entry.maps)){
      const buf=Buffer.from(files[item.filename])
      assert.equal(buf.toString('ascii',1,4),'PNG')
      assert.equal(buf.readUInt32BE(16),res);assert.equal(buf.readUInt32BE(20),res)
      const path=out+item.filename.split('/').at(-1)
      await writeFile(path,buf)
      report.files.push({label,key,length:buf.length,path})
    }
  }
}
try{
  await page.goto(url);await ready()
  await page.screenshot({path:out+'before.png'})
  await get('Material maps','all')
  await get('Face textures','face')
  await page.screenshot({path:out+'after.png'})
  assert.deepEqual(report.errors,[])
}catch(e){
  console.error(e.message);report.error=e.message
  await page.screenshot({path:out+'failure.png'})
  process.exitCode=1
}finally{
  await writeFile(out+'checks.json',JSON.stringify(report,null,2))
  await browser.close()
}
