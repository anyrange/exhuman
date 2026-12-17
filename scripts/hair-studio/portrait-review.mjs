// Invoked by TARGETS=1 in the detached contact-review fixture. Export
// through the actual Bake controls and compare the three real game packs.
import {unzipSync,strFromU8} from 'fflate'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {readPortrait} from '../../src/hair-studio/locks/portrait-player.js'

export async function reviewTargets(page,out,checks){
  const button=name=>page.getByRole('button',{name,exact:true})
  await page.evaluate(()=>{if(forma.tab!=='Hair')forma.switchTab('Hair',true)})
  await button('Edit hairstyle').click({timeout:10000})
  const tools=page.getByRole('group',{name:'Hair tools',exact:true})
  await tools.getByRole('button',{name:'Bake',exact:true}).click()
  const target=page.locator('.groom-studio select[aria-label="Target"]')
  const animation=page.locator('.groom-studio select[aria-label="Animation"]')
  assert.equal(await target.inputValue(),'console')
  assert.equal(await animation.inputValue(),'auto')
  const save=button('Game pack · ZIP')
  const fingerprint=()=>page.evaluate(()=>JSON.stringify([forma.stage.figure.studio.locks.key,forma.s.look.groom]))
  const original=await fingerprint()
  const data=checks.targets={}
  const ids=new Map()
  async function checkExport(mode,sample=false){
    const tag=mode+(sample?'-shake':'')
    await target.selectOption(mode)
    await animation.selectOption(sample?'shake':'dynamic')
    if(tag==='console'){
      await page.screenshot({path:out+'/bake.jpg',quality:97})
      await page.locator('.groom-studio').screenshot({path:out+'/panel.png'})
    }
    const [d]=await Promise.all([page.waitForEvent('download',{timeout:45000}),save.click()])
    assert.equal(await d.failure(),null)
    const path=out+'/'+tag+'.zip'
    await d.saveAs(path)
    const zip=readFileSync(path)
    const files=unzipSync(zip)
    const manifest=JSON.parse(strFromU8(files['manifest.json']))
    data[tag]={name:d.suggestedFilename(),bytes:zip.length,manifest}
    assert.equal(manifest.motion.sample,sample)
    assert.equal(manifest.motion.loop,!sample)
    assert.equal(manifest.motion.name,sample?'Shake':'Standard')
    assert.equal(manifest.version,mode==='mobile'?1:2)
    assert.deepEqual(manifest.levels.map(r=>r.id),[...(mode==='mobile'?[]:['portrait']),'near','mid','crowd'])
    for(const l of manifest.levels){
      assert.equal(files[l.file].length,l.bytes)
      assert(l.vertices<=l.budget)
      if(sample)continue
      const digest=createHash('sha256').update(files[l.file]).digest('hex')
      if(ids.has(l.id))assert.equal(ids.get(l.id),digest)
      ids.set(l.id,digest)
    }
    if(mode==='console'){
      const {m}=readPortrait(files['portrait.bin'],manifest)
      assert(m.support===!sample&&manifest.portrait.hasSpread)
      assert(files['portrait-player.js']&&files['portrait.hlsl']&&files['portrait.glsl'])
    }else assert(!Object.hasOwn(files,'portrait.bin')&&!manifest.portrait)
    assert.equal(await fingerprint(),original,'Export should leave fit and project untouched')
    assert.equal(await target.isEnabled(),true)
    console.log('[review] '+tag,manifest.motion.name,zip.length)
  }
  await checkExport('console')
  await checkExport('portable')
  await checkExport('mobile')
  if(process.env.TEST_SHAKE)await checkExport('console',true)
  await tools.getByRole('button',{name:'Edit',exact:true}).click()
  await tools.getByRole('button',{name:'Bake',exact:true}).click()
  assert.equal(await target.inputValue(),process.env.TEST_SHAKE?'console':'mobile')
  assert.equal(await fingerprint(),original)
}
