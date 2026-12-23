import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {mkdtemp,readFile,rm,symlink,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {readPackFile,readPackage,validate} from '../../../setup/package-store.ts'
import {epicRoot} from '../support/asset-paths.mjs'
import {models,managed,entries,expectedHash} from '../../../setup/package-catalog.ts'
import {requiredKeys} from '../../../setup/character-catalog.ts'
import {parseTable} from '../../../setup/table.ts'
import runtime from '../../../setup/epic-runtime.json' with {type:'json'}
import tables from '../../../setup/epic-tables.json' with {type:'json'}

async function temp(t){
  const root=await mkdtemp(join(tmpdir(),'exhuman-packs-'))
  t.after(()=>rm(root,{force:true,recursive:true}))
  return root
}

test('the pack catalog covers every required file and has only exact, pinned entries',async()=>{
  const expected=[...runtime.filter(k=>!k.startsWith('thumbs/')).map(k=>'Runtime/'+k),
    ...tables.map(k=>'Tables/'+k)]
  assert.deepEqual([...requiredKeys].sort(),expected.sort())
  assert.ok(runtime.every(key=>!key.endsWith('.wasm')))
  for(const [key,record] of entries){
    assert.ok(!key.includes('..')&&!key.startsWith('/')&&!key.includes('\\'))
    assert.match(record.sha256,/^[a-f0-9]{64}$/)
    assert.ok(record.bytes>0)
  }
  for(const item of Object.values(managed)){
    assert.ok(item.url.startsWith('https://')&&item.terms&&item.revision&&item.license)
    assert.match(item.path,/^[\w.-]+$/)
  }
  await assert.rejects(readPackFile('../secret',epicRoot),/Unknown/)
  await assert.rejects(readPackage('__proto__',epicRoot),/Unknown/)
})

test('missing core and linked models fail closed',async t=>{
  const root=await temp(t),old=join(root,'original')
  await writeFile(old,'unchanged')
  await symlink(old,join(root,models.pose.path),'file')
  await assert.rejects(readPackage('pose',root),/link/)
  assert.equal(await readFile(old,'utf8'),'unchanged')
})

test('current and legacy literal tables accept only their two pinned size and digest pairs',()=>{
  for(const key of ['Tables/posing/solver-data.js','Tables/conform/custom/presets.js']){
    const record=entries.find(([name])=>name===key)[1]
    assert.equal(expectedHash(record,record.bytes),record.sha256)
    assert.equal(expectedHash(record,record.legacy.bytes),record.legacy.sha256)
    assert.equal(expectedHash(record,record.bytes+1),undefined)
    for(const size of [record.bytes,record.legacy.bytes])
      assert.throws(()=>validate(Buffer.alloc(size),record),/checksum/)
  }
})

test('removing the original table header preserves every literal value',async t=>{
  const keys=['Tables/posing/solver-data.js','Tables/conform/custom/presets.js']
  const old=await Promise.all(keys.map(key=>readPackFile(key,epicRoot).catch(()=>null)))
  if(!old.every(Boolean))return t.skip('No installed legacy tables')
  for(const [i,key] of keys.entries()){
    const record=entries.find(([name])=>name===key)[1]
    if(old[i].length!==record.legacy.bytes)return t.skip('The installed tables are already current')
    const data=old[i].subarray(old[i].indexOf(10)+1)
    assert.equal(data.length,record.bytes)
    validate(data,record)
    assert.ok(data.toString().startsWith('export const '))
    assert.deepEqual(parseTable(key,data.toString()),parseTable(key,old[i].toString()))
  }
})

test('the legacy atlas and reproducible compressor produce the same verified geometry',async t=>{
  const {atlasKey}=await import('../../../setup/package-catalog.ts')
  const {inflateSync,deflateSync}=await import('fflate')
  const record=entries.find(([key])=>key===atlasKey)[1]
  assert.equal(expectedHash(record,record.legacy.bytes),record.legacy.sha256)
  assert.equal(expectedHash(record,record.bytes+1),undefined)
  const bytes=await readPackFile(atlasKey,epicRoot).catch(()=>null)
  if(!bytes)return t.skip('Optional atlas absent')
  const data=JSON.parse(bytes)
  for(const bone of Object.values(data))
    bone[1]=Buffer.from(deflateSync(inflateSync(Buffer.from(bone[1],'base64')),{level:9})).toString('base64')
  const encoded=Buffer.from(JSON.stringify(data))
  assert.equal(encoded.length,record.bytes)
  assert.equal(createHash('sha256').update(encoded).digest('hex'),record.sha256)
})
