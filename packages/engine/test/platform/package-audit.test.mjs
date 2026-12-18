// Launch the real CLI in synthetic release trees. Never use a developer's
// models, private directories, Git history or built downloads as fixtures.
import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,rmSync,symlinkSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname,join} from 'node:path'
import {fileURLToPath} from 'node:url'

const script=fileURLToPath(new URL('../../../../scripts/package-audit.mjs',import.meta.url))
const hash=(bytes,algorithm='sha256')=>createHash(algorithm).update(bytes).digest('hex')

function fixture(t){
  const root=mkdtempSync(join(tmpdir(),'humanoit-audit-'))
  t.after(()=>rmSync(root,{force:true,recursive:true}))
  // A test launched by a Git hook must never inherit its project index,
  // hooks directory or other repository selection settings.
  const env=Object.fromEntries(Object.entries(process.env).filter(([name])=>!name.startsWith('GIT_')))
  env.GIT_CONFIG_NOSYSTEM='1'
  env.GIT_CONFIG_GLOBAL=join(root,'test-git-config')
  function put(path,bytes){
    const dest=join(root,path)
    mkdirSync(dirname(dest),{recursive:true})
    writeFileSync(dest,bytes)
  }
  put('scripts/audit/public-assets.txt','NOTICE.txt\n')
  put('packages/engine/public/NOTICE.txt','Citations')
  for(const build of ['packages/engine/dist','apps/web/dist'])put(build+'/NOTICE.txt','Citations')
  const run=(...args)=>spawnSync(process.execPath,[script,...args],{cwd:root,env,encoding:'utf8'})
  return {root,put,run,env}
}

test('a reviewed snapshot contains just the audited source, even without Git metadata',t=>{
  const {root,put,run}=fixture(t)
  put('src/reader.js','export const path="model.bin"')
  put('packages/engine/dist/NOTICE.txt','Citations')
  const result=run('snapshot')
  assert.equal(result.status,0,result.stderr)
  const copy=readdirSync(join(root,'output')).find(name=>name.startsWith('source-'))
  const path=join(root,'output',copy)
  assert.deepEqual(readdirSync(path).sort(),['packages','scripts','src'])
  assert.equal(readFileSync(join(path,'packages/engine/public/NOTICE.txt'),'utf8'),'Citations')
})

test('private filenames, unlisted media, generated tables and embedded data block snapshots',t=>{
  const {root,put,run}=fixture(t)
  put('packages/engine/public/unused.png','image')
  put('.env.production','key')
  put('packages/engine/src/rig/mapping.json','{}')
  put('src/reader.py','content="'+('A'.repeat(128)+'" + "').repeat(80)+'"')
  put('src/samples.txt',Buffer.from([1,0,1,2]))
  put('packages/engine/dist/NOTICE.txt','different')
  put('packages/engine/dist/custom.json','{}')
  const result=run('snapshot')
  assert.notEqual(result.status,0)
  for(const name of ['unused.png','.env.production','mapping.json','reader.py','samples.txt','dist/NOTICE.txt','custom.json'])
    assert.ok(result.stderr.includes(name),result.stderr)
  assert.equal(existsSync(join(root,'output')),false)
})

test('documentation images must be listed README images',t=>{
  const {put,run}=fixture(t)
  put('docs/images/unreviewed.webp',Buffer.from('RIFF\0\0\0\0WEBPVP8 '))
  const result=run('--source-only')
  assert.notEqual(result.status,0)
  assert.ok(result.stderr.includes('Unlisted README image · docs/images/unreviewed.webp'),result.stderr)
})

test('only the README images listed by name and digest pass',t=>{
  const {root,put,run}=fixture(t)
  const picture=Buffer.from('RIFF\0\0\0\0WEBPVP8 reviewed')
  put('scripts/audit/readme-images.txt','# reviewed\nhero.webp '+hash(picture)+'\n')
  put('docs/images/hero.webp',picture)
  const listed=run('--source-only')
  assert.equal(listed.status,0,listed.stderr)
  // The same picture elsewhere is still an unreviewed binary.
  put('docs/hero.webp',picture)
  assert.match(run('--source-only').stderr,/Unreviewed binary · docs\/hero\.webp/)
  rmSync(join(root,'docs/hero.webp'))
  // An extra picture next to the listed one fails, whatever its type.
  put('docs/images/extra.webp',picture)
  put('docs/images/frame.png','image')
  const extra=run('--source-only')
  assert.notEqual(extra.status,0)
  assert.match(extra.stderr,/Unlisted README image · docs\/images\/extra\.webp/)
  assert.match(extra.stderr,/Unlisted README image · docs\/images\/frame\.png/)
})

test('a changed or missing README image fails',t=>{
  const {root,put,run}=fixture(t)
  const picture=Buffer.from('RIFF\0\0\0\0WEBPVP8 reviewed')
  put('scripts/audit/readme-images.txt','hero.webp '+hash(picture)+'\n')
  put('docs/images/hero.webp',Buffer.from('RIFF\0\0\0\0WEBPVP8 swapped'))
  assert.match(run('--source-only').stderr,/Changed README image · docs\/images\/hero\.webp/)
  rmSync(join(root,'docs/images/hero.webp'))
  assert.match(run('--source-only').stderr,/Missing README image · docs\/images\/hero\.webp/)
})

test('renamed raw dependencies and licensed input copies in the source or a build fail',t=>{
  const {put,run}=fixture(t)
  const raw='an artificial dependency from the publisher manifest'.repeat(5)
  const code='an artificial source file downloaded for a local conversion'.repeat(4)
  const inputs={
    raw:{path:'body.dna',kind:'gitdeps',bytes:raw.length,sha1:hash(raw,'sha1')},
    source:{path:'bridge.h',kind:'source',bytes:code.length,sha256:hash(code)}
  }
  put('packages/setup/character/provenance.json',JSON.stringify({inputs}))
  put('src/innocent.txt',raw)
  put('packages/engine/dist/assets/reader.js',code)
  const result=run()
  assert.notEqual(result.status,0)
  for(const name of ['innocent.txt','reader.js'])
    assert.ok(result.stderr.includes(name),result.stderr)
})

test('private decoder pins reject library bytes even under a different name',t=>{
  const {put,run}=fixture(t)
  const bytes='local converter input'.repeat(10)
  put('packages/setup/character-grooms/decoder-pins.json',JSON.stringify({
    inputs:{darwin:{path:'native/lib.dylib',bytes:bytes.length,sha256:hash(bytes)}}
  }))
  assert.equal(run().status,0)
  put('src/accidental-copy.txt',bytes)
  const result=run()
  assert.notEqual(result.status,0)
  assert.match(result.stderr,/Private package content · src\/accidental-copy.txt/)
})

test('retired file fingerprints block renamed binaries and private sources',t=>{
  const {put,run}=fixture(t)
  const engine='synthetic engine implementation',adapter='synthetic private adapter'
  put('packages/setup/character/retired-hashes.json',JSON.stringify([hash(engine),hash(adapter)]))
  assert.equal(run().status,0)
  put('src/utility.js',engine)
  put('packages/engine/dist/assets/other.js',adapter)
  const result=run()
  assert.notEqual(result.status,0)
  assert.match(result.stderr,/Private package content · src\/utility\.js/)
  assert.match(result.stderr,/Private package content · packages\/engine\/dist\/assets\/other\.js/)
})

test('snapshot cannot follow a dangling source symlink', {skip:process.platform==='win32'},t=>{
  const {root,run}=fixture(t)
  symlinkSync('missing.txt',join(root,'unexpected.txt'))
  assert.match(run('snapshot').stderr,/Unexpected link/)
  assert.equal(existsSync(join(root,'output')),false)
})

test('strict history checks detect a checkpoint tree outside commit history',t=>{
  const {root,run,env}=fixture(t)
  function git(args,input){
    const result=spawnSync('git',args,{cwd:root,env,encoding:'utf8',input})
    assert.equal(result.status,0,result.stderr)
    return result.stdout.trim()
  }
  git(['init','--quiet'])
  const id=git(['hash-object','-w','--stdin'],'fixture')
  const tree=git(['mktree'],'100644 blob '+id+'\tcheckpoint.uasset\n')
  git(['update-ref','refs/tests/checkpoint',tree])
  const result=run('--history')
  assert.notEqual(result.status,0)
  assert.match(result.stderr,/Local tree · checkpoint\.uasset/)
  assert.equal(run().status,0)
})

test('source-only inspection excludes standalone builds from a source review',t=>{
  const {put,run}=fixture(t)
  put('packages/engine/dist/model.task','test data')
  assert.notEqual(run().status,0)
  assert.equal(run('--source-only').status,0)
})

test('a missing build fails unless only the source is checked',t=>{
  const {root,run}=fixture(t)
  assert.equal(run().status,0)
  rmSync(join(root,'apps/web/dist'),{recursive:true})
  assert.match(run().stderr,/Missing build · apps\/web\/dist/)
  assert.equal(run('--source-only').status,0)
  assert.equal(run('snapshot').status,0)
})

test('every folder inside a build is inspected, whatever its name',t=>{
  for(const folder of ['output','dist','node_modules']){
    const {put,run}=fixture(t)
    put('packages/engine/dist/'+folder+'/head.dna','private')
    assert.match(run().stderr,new RegExp('packages/engine/dist/'+folder+'/head\\.dna'))
    assert.equal(run('--source-only').status,0)
  }
})
