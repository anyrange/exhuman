import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {mkdtemp,readFile,readdir,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import test from 'node:test'
import {epicRoot} from '../../../setup/epic-paths.mjs'
import {checkGroom,convertGroom} from '../../../setup/character-grooms/convert.mjs'
import {stageDecoder} from '../../../setup/character-grooms/decoder.mjs'
import pins from '../../../setup/character-pins.json' with {type:'json'}
import catalog from '../../../setup/epic-grooms.json' with {type:'json'}
import files from '../../../setup/pack-files.json' with {type:'json'}
import {validate} from '../../../setup/package-store.mjs'

test('every optional groom has exactly one known source and one binary output',()=>{
  const {inputs,outputs}=pins.groups.grooms
  assert.deepEqual(inputs.slice().sort(),Object.keys(catalog).map(cut=>cut+'.uasset').sort())
  assert.deepEqual(outputs.slice().sort(),Object.keys(catalog).map(cut=>'Runtime/epic/grooms/'+cut+'.bin').sort())
})

test('bad source bytes, unlisted styles and pre-cancelled jobs fail before the decoder starts',async()=>{
  const cut=Object.keys(catalog)[0]
  for(const value of ['../'+cut,'constructor','__proto__',[cut]])
    await assert.rejects(convertGroom({cut:value}),/Unknown studio hairstyle/)
  await assert.rejects(convertGroom({cut,asset:Buffer.from('wrong')}),/checksum/)
  const signal=AbortSignal.abort()
  await assert.rejects(convertGroom({cut,signal}),{name:'AbortError'})
  await assert.rejects(checkGroom({signal}),{name:'AbortError'})
})

test('the decoder must match the exact licensed library before staging or loading',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'humanoit-decoder-test-'))
  const original=process.env.HUMANOIT_GROOM_OODLE
  t.after(async()=>{
    if(original===undefined)delete process.env.HUMANOIT_GROOM_OODLE
    else process.env.HUMANOIT_GROOM_OODLE=original
    await rm(dir,{force:true,recursive:true})
  })
  const path=join(dir,'invalid')
  const bytes=({darwin:1239584,linux:685360,win32:637952})[process.platform]??100
  await writeFile(path,Buffer.alloc(bytes))
  process.env.HUMANOIT_GROOM_OODLE=path
  await assert.rejects(stageDecoder(dir))
  assert.deepEqual(await readdir(dir),['invalid'])
  const status=await checkGroom()
  assert.equal(status.available,false)
  assert.match(status.reason,/HUMANOIT_GROOM_OODLE/)
  assert.ok(!status.reason.includes(dir))
})

const bodyFile=join(epicRoot,'Runtime/epic/form-v1.bin')
const sourceDir=join(epicRoot,'Hair-tools')
const local=existsSync(bodyFile)&&pins.groups.grooms.inputs.every(name=>existsSync(join(sourceDir,name)))
test('verified local UE 5.9 assets reproduce both catalogued Humanoit grooms', {skip:!local}, async t=>{
  const status=await checkGroom()
  if(!status.available)return t.skip(status.reason)
  const body=await readFile(bodyFile)
  for(const cut of Object.keys(catalog)){
    const asset=await readFile(join(sourceDir,cut+'.uasset'))
    await assert.rejects(convertGroom({cut,asset,body:Buffer.from('wrong')}),/checksum/)
    const result=await convertGroom({cut,asset,body})
    assert.equal(result.length,6664000)
    const installed=join(epicRoot,'Runtime/epic/grooms',cut+'.bin')
    const record=files['Runtime/epic/grooms/'+cut+'.bin']
    validate(result,record)
    if(existsSync(installed)){
      const prior=validate(await readFile(installed),record)
      const coordinates=(20000+480)*24*3*4
      assert.ok(result.subarray(coordinates).equals(prior.subarray(coordinates)))
      for(let i=0;i<coordinates;i+=4){
        const delta=Math.abs(result.readFloatLE(i)-prior.readFloatLE(i))
        assert.ok(delta<=(i%288<12?0:5e-7))
      }
    }
  }
})
