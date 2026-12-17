import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,rmSync,symlinkSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {localMotion,motionRequest} from '../../services/motion-local.mjs'

test('optional captures are limited to local development and exact same-origin requests',async t=>{
  const tmp=mkdtempSync(join(tmpdir(),'humanoit-motion-'))
  const home=process.env.HOME
  process.env.HOME=tmp
  t.after(()=>{
    if(home===undefined)delete process.env.HOME
    else process.env.HOME=home
    rmSync(tmp,{recursive:true,force:true})
  })
  const demos=env=>JSON.parse(localMotion.config({},env).define.__HUMANOIT_MOTION_DEMOS__)
  assert.deepEqual(demos({command:'serve'}),[])
  const root=join(tmp,'Humanoit','PrivateAssets','Motion')
  const motionFile=name=>join(root,name)
  mkdirSync(root,{recursive:true})
  writeFileSync(motionFile('Sitting.bin'),'demo')
  symlinkSync(motionFile('Sitting.bin'),motionFile('Dance.glb'))
  assert.deepEqual(demos({command:'serve'}),['Sitting.bin'])
  assert.deepEqual(demos({command:'serve',isPreview:true}),[])
  assert.deepEqual(demos({command:'build'}),[])
  const server=createServer((req,res)=>motionRequest(req,res,()=>{res.writeHead(404);res.end()}))
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>server.close())
  const base='http://127.0.0.1:'+server.address().port+'/motion/'
  const headers={'Sec-Fetch-Site':'same-origin'}
  const good=await fetch(base+'Sitting.bin',{headers})
  assert.equal(good.status,200)
  assert.equal(good.headers.get('cache-control'),'no-store')
  assert.equal(await good.text(),'demo')
  assert.equal((await fetch(base+'Dance.glb',{headers})).status,404)
  assert.equal((await fetch(base+'Sitting.bin')).status,403)
  assert.equal((await fetch(base+'Sitting.bin',{headers:{...headers,Origin:'https://other.test'}})).status,403)
  assert.notEqual((await fetch(base+'SHA256SUMS',{headers})).status,200)
})
