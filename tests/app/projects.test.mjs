import assert from 'node:assert/strict'
import test from 'node:test'
import {createHash} from 'node:crypto'
import {createServer} from 'node:http'
import {mkdtemp,readFile,readdir,rm,stat,symlink,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {zipSync,strToU8} from 'fflate'
import {projectMiddleware} from '../../services/projects.mjs'

const preview=Uint8Array.from([255,216,255,217])
const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
function bundle(name,corrupt=false){
  const asset=strToU8('portrait'),id=hash(asset)
  const doc={name,preset:'asian',attachments:{referenceFront:{id}}}
  return zipSync({'project.json':strToU8(JSON.stringify(doc)),['assets/'+id]:corrupt?strToU8('broken'):asset,'thumbnail.jpg':preview})
}
async function fixture(t){
  const dir=await mkdtemp(join(tmpdir(),'humanoit-files-'))
  const server=createServer(projectMiddleware(dir))
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  t.after(async()=>{server.close();await rm(dir,{recursive:true,force:true})})
  const base='http://127.0.0.1:'+server.address().port
  const headers={'X-Humanoit':'projects',Origin:base}
  const get=(file,extra='')=>fetch(base+(file?'/?file='+encodeURIComponent(file)+extra:'/'),{headers})
  const save=(file,body,version,options={})=>fetch(base+'/?file='+encodeURIComponent(file),{method:'POST',body,
    headers:{...headers,'Content-Type':'application/octet-stream',...(version?{'X-Project-Version':version}:{}),...options}})
  return {dir,base,get,save}
}
test('workspace supports legacy projects, embedded previews and exact portable bytes',async t=>{
  const {dir,get,save}=await fixture(t)
  const file='Arpi 01 · Երևան.humanoit',body=bundle('Arpi')
  const saved=await (await save(file,body)).json()
  assert.equal(saved.file,file)
  assert.equal(saved.hasThumbnail,true)
  assert.equal(saved.size,body.length)
  if(process.platform!=='win32')assert.equal((await stat(join(dir,file))).mode&0o777,0o600)
  for(const ext of ['.forma','.ultrahuman'])await writeFile(join(dir,'Sample'+ext),body)
  await writeFile(join(dir,'notes.txt'),'ignored')
  const {projects}=await (await get()).json()
  assert.equal(projects.length,3)
  assert.deepEqual(projects.find(p=>p.file===file),saved)
  const r=await get(file)
  assert.equal(r.headers.get('X-Project-Version'),saved.version)
  assert.equal(r.headers.get('X-Project-Updated'),String(saved.updated))
  assert.equal(r.headers.get('cache-control'),'no-store')
  assert.deepEqual(new Uint8Array(await r.arrayBuffer()),body)
  assert.deepEqual(new Uint8Array(await (await get(file,'&thumbnail=1')).arrayBuffer()),preview)
  assert.equal((await save('Sample.forma',body)).status,400)
})
test('a stale tab, duplicate name or broken bundle cannot replace a project',async t=>{
  const {dir,get,save}=await fixture(t)
  const file='Arpi.humanoit',first=bundle('first')
  const {version}=await (await save(file,first)).json()
  assert.equal((await save(file,bundle('duplicate'))).status,409)
  assert.equal((await save(file,bundle('broken',true),version)).status,400)
  assert.equal((await save(file,first.slice(0,-20),version)).status,400)
  assert.deepEqual(new Uint8Array(await readFile(join(dir,file))),first)
  const saves=await Promise.all([save(file,bundle('second'),version),save(file,bundle('third'),version)])
  assert.deepEqual(saves.map(r=>r.status).sort(),[200,409])
  const latest=await saves.find(r=>r.ok).json()
  assert.notEqual(version,latest.version)
  assert.equal((await get(file)).headers.get('X-Project-Version'),latest.version)
  assert.equal((await save(file,first,version)).status,409)
  assert.deepEqual(await readdir(dir),[file])
  await rm(join(dir,file))
  assert.equal((await save(file,first,latest.version)).status,409)
})
test('workspace is local only and skips unrelated files, symlinks and invalid paths',async t=>{
  const {base,dir,save,get}=await fixture(t)
  const body=bundle('test')
  assert.equal((await fetch(base)).status,403)
  for(const Origin of ['null','https://example.com',base+'1','']){
    assert.equal((await save('test.humanoit',body,null,{Origin})).status,403)
  }
  for(const file of ['../test.humanoit','a/b.humanoit','a\\b.humanoit','.hidden.humanoit','test.json','test.humanoit\0']){
    assert.equal((await get(file)).status,400)
    assert.equal((await save(file,body)).status,400)
  }
  if(process.platform!=='win32'){
    await writeFile(join(dir,'secret.txt'),'unrelated')
    await symlink('secret.txt',join(dir,'link.humanoit'))
    assert.equal((await get('link.humanoit')).status,404)
    assert.equal((await save('link.humanoit',body,'bogus')).status,409)
    assert.deepEqual(await (await get()).json(),{projects:[]})
  }
})
