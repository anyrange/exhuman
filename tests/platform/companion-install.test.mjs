import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {once} from 'node:events'
import {createServer} from 'node:http'
import {join,dirname} from 'node:path'
import {tmpdir} from 'node:os'
import {cp,mkdir,mkdtemp,readdir,rm,symlink,writeFile} from 'node:fs/promises'
import {companionPaths} from '../../services/companion-install.mjs'
import {characterBase,generatedKeys,managedFolder,requiredKeys} from '../../services/character-catalog.mjs'
import {contactKey,fileRoute,modelRoute,packageBase,textileKeys} from '../../services/package-catalog.mjs'
import {availableFiles,readMountedFile} from '../../services/package-store.mjs'
import {packageHandler} from '../../services/package-service.mjs'
import {loadTables} from '../../services/epic-data.mjs'
import files from '../../services/pack-files.json' with {type:'json'}
import tables from '../../services/epic-tables.json' with {type:'json'}

async function setup(t){
  const home=await mkdtemp(join(tmpdir(),'humanoit-first-run-'))
  t.after(()=>rm(home,{recursive:true,force:true}))
  const paths=companionPaths(home,{})
  const handler=packageHandler(paths)
  const server=createServer((req,res)=>handler(req,res,()=>res.writeHead(404).end()))
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>{server.close();server.closeAllConnections()})
  const origin='http://127.0.0.1:'+server.address().port
  return {...paths,home,get:key=>fetch(origin+key)}
}

// Pin tiny synthetic records in this test process. No private inputs, actual
// downloads, installed packages or shared directories are used.
async function fixture(t,folder,key,value=key){
  const record=files[key],original={...record}
  t.after(()=>Object.assign(record,original))
  record.bytes=Buffer.byteLength(value)
  record.sha256=createHash('sha256').update(value).digest('hex')
  const path=join(folder,key)
  await mkdir(dirname(path),{recursive:true})
  await writeFile(path,value)
  return path
}

test('checking a new Companion neither requires nor creates a local source or installation',async t=>{
  const {get,home,pack,source}=await setup(t)
  assert.notEqual(pack,source)
  assert.deepEqual(await (await get(characterBase)).json(),{present:[],installed:[]})
  assert.deepEqual(await (await get(packageBase)).json(),{present:[],installed:[]})
  assert.deepEqual(await readdir(home),[])
  assert.equal(companionPaths(home,{HUMANOIT_EPIC_ROOT:source}).source,undefined)
  assert.equal(companionPaths(home,{HUMANOIT_IMPORT_ROOT:home}).source,home)
})

test('managed data alone passes the startup check and local table reader',async t=>{
  const {get,pack,root,source}=await setup(t)
  for(const key of requiredKeys){
    const data=key.endsWith('.json')?'{}':key.endsWith('.js')?'export const example=1':key
    await fixture(t,join(root,managedFolder,generatedKeys.get(key)),key,data)
  }
  assert.deepEqual(await (await get(characterBase)).json(),{present:requiredKeys,installed:[]})
  assert.deepEqual(Object.keys(loadTables(pack,root)),tables)
  await assert.rejects(readdir(pack),{code:'ENOENT'})
  await assert.rejects(readdir(source),{code:'ENOENT'})
})

test('read-only optional data works independently alongside installed stocking details',async t=>{
  const {get,pack,root,source}=await setup(t)
  const key='BodySources/Athletic.body'
  const path=await fixture(t,source,key)
  await fixture(t,pack,contactKey,'old contact data')
  await fixture(t,source,'Addons/stockings/stocking-weave.png','weave')
  await writeFile(join(source,'extra.wasm'),'unlisted')
  const {present}=await (await get(packageBase)).json()
  assert.deepEqual(present.sort(),[key,contactKey,'Addons/stockings/stocking-weave.png'].sort())
  assert.deepEqual(await (await get(characterBase)).json(),{present:[],installed:[]})
  assert.equal(await (await get(fileRoute(key))).text(),key)
  assert.equal((await get(fileRoute('extra.wasm'))).status,404)
  assert.equal(await (await get(fileRoute(contactKey))).text(),'old contact data')
  assert.equal(await (await get(fileRoute('Addons/stockings/stocking-weave.png'))).text(),'weave')
  assert.deepEqual(await availableFiles(pack),[contactKey])
  await assert.rejects(readdir(root),{code:'ENOENT'})

  await writeFile(path,'x'.repeat(key.length))
  assert.equal((await get(fileRoute(key))).status,404)
  await assert.rejects(readMountedFile(key,pack,root,source),/checksum/)
  await rm(path)
  await symlink(join(pack,contactKey),path,'file')
  await assert.rejects(readMountedFile(key,pack,root,source),/link/)
})

test('existing add-ons are reused, while generated models stay in the managed store',async t=>{
  const {get,source}=await setup(t)
  await fixture(t,source,'Addons/anatomy/atlas.json','{}')
  const key=requiredKeys[0]
  await fixture(t,source,key)
  assert.deepEqual(await (await get(characterBase)).json(),{present:[],installed:['anatomy']})
  assert.deepEqual(await (await get(packageBase)).json(),{present:['Addons/anatomy/atlas.json'],installed:['anatomy']})
  assert.equal((await get(fileRoute(key))).status,404)
  assert.equal(await (await get(modelRoute('anatomy'))).text(),'{}')
})

