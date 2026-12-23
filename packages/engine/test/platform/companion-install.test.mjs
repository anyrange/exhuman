import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {once} from 'node:events'
import {createServer} from 'node:http'
import {join,dirname} from 'node:path'
import {tmpdir} from 'node:os'
import {mkdir,mkdtemp,readdir,rm,symlink,writeFile} from 'node:fs/promises'
import {companionPaths} from '../../../setup/companion-install.mjs'
import {characterBase,generatedKeys,managedFolder,requiredKeys} from '../../../setup/character-catalog.mjs'
import {contactKey} from '../../../setup/package-catalog.mjs'
import {readMountedFile} from '../../../setup/package-store.mjs'
import {packageHandler} from '../../../setup/package-service.mjs'
import {loadTables} from '../../../setup/epic-data.mjs'
import files from '../../../setup/pack-files.json' with {type:'json'}
import tables from '../../../setup/epic-tables.json' with {type:'json'}

async function setup(t){
  const home=await mkdtemp(join(tmpdir(),'exhuman-first-run-'))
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

test('managed data alone passes the startup check and local table reader',async t=>{
  const {get,pack,root}=await setup(t)
  for(const key of requiredKeys){
    const data=key.endsWith('.json')?'{}':key.endsWith('.js')?'export const example=1':key
    await fixture(t,join(root,managedFolder,generatedKeys.get(key)),key,data)
  }
  assert.deepEqual(await (await get(characterBase)).json(),{present:requiredKeys,installed:[]})
  assert.deepEqual(Object.keys(loadTables(pack,root)),tables)
  await assert.rejects(readdir(pack),{code:'ENOENT'})
})

test('checking an empty installation creates nothing',async t=>{
  const {get,home}=await setup(t)
  assert.deepEqual(await (await get(characterBase)).json(),{present:[],installed:[]})
  assert.deepEqual(await readdir(home),[])
})

test('a changed or linked file in the mounted pack is refused',async t=>{
  const {pack,root}=await setup(t)
  const key='BodySources/Athletic.body'
  const path=await fixture(t,pack,key)
  const other=await fixture(t,pack,contactKey)
  assert.equal((await readMountedFile(key,pack,root)).toString(),key)
  await writeFile(path,'x'.repeat(key.length))
  await assert.rejects(readMountedFile(key,pack,root),/checksum/)
  await rm(path)
  await symlink(other,path,'file')
  await assert.rejects(readMountedFile(key,pack,root),/link/)
})

test('an optional package counts as installed from the pack or the managed store',async t=>{
  const {get,pack}=await setup(t)
  await fixture(t,pack,'Addons/anatomy/atlas.json','{}')
  assert.deepEqual(await (await get(characterBase)).json(),{present:[],installed:['anatomy']})
})
