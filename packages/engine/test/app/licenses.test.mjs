import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {notices,sameNotice} from '../../../../scripts/licenses.mjs'

// Repository-level notices live at the workspace root; the rest belongs to the engine package.
const read=file=>readFileSync(new URL((/^(README|LICENSES?)\b/.test(file)?'../../../../':'../../')+file,import.meta.url),'utf8')
test('notice checks allow CRLF but still detect changed text',()=>{
  assert.ok(sameNotice('author\r\nterms\r\n','author\nterms\n'))
  assert.ok(!sameNotice('author\r\n','author\nterms\n'))
})

test('generated notices match installed runtime packages and scoped license',()=>{
  for(const [file,expected] of Object.entries(notices())){
    assert.ok(sameNotice(read('public/licenses/'+file),expected),file+' is stale. Run vp run licenses:generate.')
  }
  const deps=read('public/licenses/Dependencies.txt')
  const runtimeDeps=JSON.parse(read('package.json')).dependencies
  for(const [pkg,spec] of Object.entries(runtimeDeps)){
    if(pkg.startsWith('@exhuman/')){assert.equal(spec,'workspace:*',pkg);continue}
    assert.ok(deps.includes('\n'+pkg+' '),pkg)
  }
})

test('Editor notices link to local credits and distinguish separately installed assets',()=>{
  for(const file of ['README.md','LICENSES.md','LICENSE','src/app/about.js','src/epic/export-terms.ts','vite.config.js','public/licenses/index.html']){
    assert.doesNotMatch(read(file),/fork of (?:the )?Unreal/i,file)
  }
  for(const file of ['editor.html']){
    assert.doesNotMatch(read(file),/license-strip|startup-credit/)
  }
  for(const file of ['src/app/dialogs.js','src/app/nixie/project-dialogs.js']){
    assert.match(read(file),/About exhuman.*showAbout/)
  }
  assert.match(read('src/app/about.js'),/licenses\/index\.html/)
  const credits=read('public/licenses/index.html')
  for(const [,href] of credits.matchAll(/href="([^"]+)"/g)){
    if(!href.startsWith('https://'))assert.ok(read('public/licenses/'+href).length>0,href)
  }
  assert.ok(credits.includes('href="NixieFX.txt"'))
  const nixie=read('public/licenses/NixieFX.txt')
  assert.ok(nixie.includes('src/app/nixie/') && nixie.includes('MIT License'))
  assert.ok(nixie.endsWith(read('LICENSE').slice(read('LICENSE').indexOf('Permission is hereby granted'))))
  assert.match(credits,/Epic Games, Inc./)
  assert.match(credits,/disclaim\s+all representations, warranties, conditions and liabilities/)
  const revision=read('public/licenses/Unreal-Engine.txt').match(/Last updated: (.+)/)[1]
  const gateway=read('src/app/download.ts')
  assert.match(gateway,/createExportConsent.*epic\/export-terms\.[jt]s/)
  assert.doesNotMatch(gateway,/import\.meta\.env.*DEV|location\.hostname/)
  const code=read('src/epic/export-terms.ts')
  assert.doesNotMatch(code,/import\.meta\.env.*DEV|location\.hostname/)
  assert.ok(code.includes(revision))
  assert.ok(code.includes(new Date(revision+' UTC').toISOString().slice(0,10)))
})

test('covered downloads require agreement, reuse it for one revision and fail closed on dismissal',async t=>{
  // Simulate dialog results with a private fake DOM. Never accept any actual terms.
  const store=new Map([['humanoit.export.unreal.older','accepted']])
  const dialogs=[],downloads=[]
  const document={
    body:{append(){}},
    createElement(tag){
      if(tag==='dialog')return {
        setAttribute(){},showModal(){dialogs.push(this)},remove(){},
        finish(value){this.returnValue=value;this.onclose()}
      }
      assert.equal(tag,'a')
      return {click(){downloads.push(this.download)},remove(){}}
    }
  }
  const originals=new Map()
  for(const [name,value] of Object.entries({document,sessionStorage:{
    getItem:key=>store.get(key),setItem:(key,value)=>store.set(key,value)
  }})){
    originals.set(name,Object.getOwnPropertyDescriptor(globalThis,name))
    Object.defineProperty(globalThis,name,{value,configurable:true})
  }
  t.after(()=>{
    for(const [name,old] of originals)if(old)Object.defineProperty(globalThis,name,old)
    else delete globalThis[name]
  })
  t.mock.method(globalThis,'setTimeout',fn=>fn())
  const {download}=await import('../../src/app/download.ts?test')
  assert.equal(await download('render','view.png','image/png',{covered:false}),true)
  assert.equal(dialogs.length,0)
  assert.equal(await download('{}','my-preset.json','application/json'),true)
  assert.equal(dialogs.length,0)
  assert.equal(await download('fixture','body.dna'),false)
  assert.equal(await download('fixture','face.DNA','application/octet-stream',{covered:false}),false)
  assert.equal(dialogs.length,0)
  const first=download('fixture','a.obj'),second=download('fixture','b.glb')
  assert.equal(dialogs.length,1)
  assert.match(dialogs[0].innerHTML,/royalty obligations/)
  assert.match(dialogs[0].innerHTML,/Unreal-Engine.txt/)
  dialogs[0].finish('')
  assert.deepEqual(await Promise.all([first,second]),[false,false])
  assert.deepEqual(downloads,['view.png','my-preset.json'])
  assert.equal(store.size,1)
  const retry=download('fixture','a.obj')
  dialogs[1].finish('cancel')
  assert.equal(await retry,false)
  const simulated=download('fixture','a.obj')
  dialogs[2].finish('agree')
  assert.equal(await simulated,true)
  const reloaded=await import('../../src/app/download.ts?reloaded')
  assert.equal(await reloaded.download('fixture','b.glb'),true)
  assert.equal(dialogs.length,3)
  assert.deepEqual(downloads,['view.png','my-preset.json','a.obj','b.glb'])
})
