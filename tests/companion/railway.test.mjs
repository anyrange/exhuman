import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {once} from 'node:events'
import {test} from 'node:test'
import {companionObject,hostedDownload} from '../../deploy/bucket.mjs'
import {webServer} from '../../deploy/web.mjs'
import {publishArchive} from '../../scripts/publish-companion.mjs'
import {companionCommand} from '../../src/platform/web/install-command.js'

const bytes=Buffer.from('test package')
const sha256=createHash('sha256').update(bytes).digest('hex')
const file='humanoit-companion-cli-'+sha256.slice(0,16)+'.zip'
const item={platform:'cli',arch:'any',size:bytes.length,sha256,file}
const manifest={protocol:1,downloads:[item]}
const config={bucketName:'test-bucket',region:'auto',endpoint:'https://t3.storageapi.dev',
  accessKeyId:'id-for-testing',secretAccessKey:'synthetic-only',urlStyle:'virtual-host'}
const env={AWS_S3_BUCKET_NAME:config.bucketName,AWS_DEFAULT_REGION:config.region,AWS_ENDPOINT_URL:config.endpoint,
  AWS_ACCESS_KEY_ID:config.accessKeyId,AWS_SECRET_ACCESS_KEY:config.secretAccessKey}

test('Railway signs only the current CLI release and never puts a signed URL into the clipboard',async t=>{
  const download=hostedDownload(env,manifest)
  const server=webServer(download)
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>server.close())
  const origin='http://127.0.0.1:'+server.address().port
  const route=origin+'/companion/'+file
  for(const platform of ['macos','windows','linux']){
    const {command}=companionCommand(manifest,origin,platform)
    assert(command.includes(route))
    assert.match(command,/--proto-redir ['"]?=https['"]? --max-redirs 1/)
    assert(!/storageapi|X-Amz|synthetic-only|id-for-testing/i.test(command))
  }
  let lastSignature
  for(const method of ['GET','HEAD']){
    const result=await fetch(route+'?key=another-file',{method,redirect:'manual'})
    assert.equal(result.status,307)
    assert.match(result.headers.get('cache-control'),/no-store/)
    const url=new URL(result.headers.get('location'))
    assert.equal(url.origin,'https://test-bucket.t3.storageapi.dev')
    assert.equal(url.pathname,'/companion/'+file)
    assert.equal(url.searchParams.get('X-Amz-Expires'),'300')
    assert(!url.href.includes('synthetic-only'))
    assert(!url.href.includes('another-file'))
    const signed=url.searchParams.get('X-Amz-Signature')
    assert.match(signed,/^[a-f0-9]{64}$/)
    assert.notEqual(signed,lastSignature)
    lastSignature=signed
  }
  assert.equal((await fetch(route,{method:'POST'})).status,405)
  for(const path of ['/companion/humanoit-companion-cli-0000000000000000.zip','/companion/other.zip','/deploy/web.mjs']){
    const res=await fetch(origin+path,{redirect:'manual'})
    assert.equal(res.status,404)
    assert(!res.headers.has('location'))
  }
})

test('reject incomplete bucket config, foreign endpoints and non-release paths',async()=>{
  assert.throws(()=>hostedDownload({},manifest))
  for(const patch of [{endpoint:'https://unrelated.test'},{endpoint:'http://t3.storageapi.dev'},{bucketName:'../../x'},{urlStyle:'none'}])
    assert.throws(()=>companionObject({...config,...patch},file))
  for(const patch of [{file:'../other'},{file:'humanoit-companion-cli-0123456789abcdef.zip'},{sha256:'bad'}])
    assert.throws(()=>hostedDownload(env,{...manifest,downloads:[{...item,...patch}]}))
  const object=companionObject({...config,urlStyle:'path'},file)
  assert.equal(new URL(await object.location('GET')).pathname,'/test-bucket/companion/'+file)
  await assert.rejects(object.location('PUT'))
})

test('publish checks existing objects, writes only missing bytes and verifies the downloaded release',async()=>{
  const calls=[]
  let head=404,put=200,download=bytes
  const object={
    async request(method,init){
      calls.push(method)
      if(method==='HEAD')return new Response(null,{status:head})
      assert.equal(init.headers['If-None-Match'],'*')
      assert.equal(init.headers['x-amz-content-sha256'],sha256)
      assert.deepEqual(init.body,bytes)
      return new Response(null,{status:put})
    },
    location:async method=>{assert.equal(method,'GET');return 'https://storage.test/file'}
  }
  const request=async(url,opts)=>{
    calls.push('GET')
    assert.equal(opts.redirect,'error')
    return new Response(download,{headers:{'Content-Length':String(download.length)}})
  }
  const publish=(archive=bytes)=>publishArchive(object,item,archive,request)
  await publish()
  assert.deepEqual(calls.splice(0),['HEAD','PUT','GET'])
  head=200
  await publish()
  assert.deepEqual(calls.splice(0),['HEAD','GET'])
  download=Buffer.alloc(bytes.length)
  await assert.rejects(publish(),/does not match/)
  assert.deepEqual(calls.splice(0),['HEAD','GET'])
  head=403
  await assert.rejects(publish(),/HTTP 403/)
  assert.deepEqual(calls.splice(0),['HEAD'])
  head=404
  put=500
  await assert.rejects(publish(),/HTTP 500/)
  assert.deepEqual(calls.splice(0),['HEAD','PUT'])
  await assert.rejects(publish(download),/changed/)
  assert.deepEqual(calls,[])
})
