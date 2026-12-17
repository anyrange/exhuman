// From the repository root, run node scripts/clothing-cards/render.mjs
// with optional product IDs. No running editor, Companion or asset packs.
import {build} from 'esbuild'
import {chromium} from 'playwright-core'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {mkdir,writeFile} from 'node:fs/promises'

const dir=process.env.CARD_OUTPUT||'public/thumbs/garments'
const bundle=await build({
  entryPoints:[fileURLToPath(new URL('./studio.mjs',import.meta.url))],
  bundle:true,platform:'browser',format:'esm',write:false,
  plugins:[{name:'empty-editor-tables',setup(api){
    api.onLoad({filter:/[\\/]epic[\\/]tables\.js$/},()=>({contents:'export default {textiles:[]}'}))
  }}]
})
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--disable-background-networking','--enable-unsafe-swiftshader']})
try{
  const page=await browser.newPage()
  const failures=[]
  // Give the recipes a secure context for UUIDs, with no network access.
  await page.route('**/*',route=>{
    failures.push('Unexpected asset request '+route.request().url())
    return route.abort()
  })
  await page.route('https://studio.test/',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><title>Studio</title>'}))
  await page.goto('https://studio.test/')
  page.on('pageerror',e=>failures.push(e.message))
  page.on('console',m=>{if(m.type()==='error')failures.push(m.text())})
  await page.addScriptTag({type:'module',content:bundle.outputFiles[0].text})
  await page.waitForFunction(()=>!!window.capture)
  const all=await page.evaluate(()=>window.all)
  const selection=process.argv.slice(2)
  const ids=selection.length?selection:all
  for(const id of ids)if(!all.includes(id))throw Error('Unexpected product '+id)
  await mkdir(dir,{recursive:true})
  for(const id of ids)for(const side of [false,true]){
    const bytes=await page.evaluate(input=>window.capture(input),{id,side})
    if(failures.length)throw Error(failures.join('\n'))
    if(!bytes.startsWith('data:image/webp;base64,'))throw Error('WebP output unavailable')
    const buffer=Buffer.from(bytes.split(',')[1],'base64')
    const file=id+(side?'-side':'')+'.webp'
    await writeFile(join(dir,file),buffer)
    console.log(file,buffer.length)
  }
}finally{await browser.close()}
