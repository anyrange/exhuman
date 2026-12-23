import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,readFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {epicRoot,resolveAsset,resolveTable} from '../support/asset-paths.mjs'
import {epicRoutes} from '../../../setup/epic-local.ts'
import {assetRoots} from '../../../setup/asset-roots.ts'
import assets from '../../../setup/epic-runtime.json' with {type:'json'}
import tables from '../../../setup/epic-tables.json' with {type:'json'}

test('Only listed local pack files use private locations and no data ships inline',()=>{
  for(const key of assets){
    const path='public/'+key
    assert.equal(resolveAsset(path),join(epicRoot,'Runtime',key))
    assert.equal(resolveAsset(new URL('../../'+path,import.meta.url)),resolveAsset(path))
    assert.ok(!existsSync(path),path)
  }
  for(const key of tables){
    const path='src/'+key
    assert.equal(resolveTable(path),join(epicRoot,'Tables',key))
    if(key.endsWith('.json'))assert.ok(!existsSync(path),path)
    else {
      // The key names a file of the pack; the module that reads it is src/<key> as .ts. The pack also
      // holds tables of upstream editor features that exhuman does not have.
      const module=path.replace(/\.js$/,'.ts')
      if(!existsSync(module))continue
      const source=readFileSync(module,'utf8')
      assert.ok(source.includes("tables['"+key+"']") && source.length<512,path)
    }
  }
  for(const key of ['body/momentum.fmr','studio/momentum.skin','studio/momentum.ao','portrait/lip-scan/height.r8']){
    assert.equal(resolveAsset('public/'+key),join(epicRoot,'Addons',key))
    assert.ok(!existsSync('public/'+key))
  }
  for(const file of ['public/auto-align/face.task','public/auto-align/pose.task','public/epic/unlisted.bin'])
    assert.equal(resolveAsset(file),resolve(file))
})

test('The private pack is loopback only and unrelated requests pass through',async()=>{
  const origin='http://127.0.0.1:5848'
  async function request(url,headers={},address='127.0.0.1',method='GET'){
    const req={url,headers:{host:'127.0.0.1:5848',...headers},socket:{remoteAddress:address},method}
    let status
    const res={setHeader(){},writeHead(code){status=code},end(){return status}}
    return epicRoutes(assetRoots())(req,res,()=>null)
  }
  for(const url of ['/api/exh/epic-tables','/epic/form-v1.bin','/api/exh/body-detail','/body/momentum.fmr','/stockings/stocking-folds.png',
    '/api/exh/athletic-body','/api/exh/body-detail/0']){
    assert.equal(await request(url,{origin:'https://example.org'}),403)
    assert.equal(await request(url,{host:'example.org'}),403)
    assert.equal(await request(url,{'sec-fetch-site':'cross-site'}),403)
    assert.equal(await request(url,{},'192.0.2.1'),403)
    assert.equal(await request(url,{},'127.0.0.1','POST'),403)
    assert.ok([200,404].includes(await request(url,{origin},'127.0.0.1','HEAD')))
  }
  for(const url of ['/epic/../Tables/rig/mapping.json','/epic/not-listed.bin','/epic/','/stockings/anything.png',
    '/api/exh/body-detail/../Skin/000.bin','/Skin/surface-2-2048.bin',
    '/api/exh/body-sources','/BodySources/Athletic.body','/api/exh/body-detail/9'])
    assert.equal(await request(url),null)
})
