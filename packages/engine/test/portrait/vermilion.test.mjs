// @needs-assets
import {addonPath} from '../../../setup/addon-path.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolveAsset} from '../../../setup/epic-paths.mjs'
import {readEpic} from '../../src/epic/archive.ts'
import {lipField} from '../../src/portrait/vermilion.ts'
import {skipWithoutAddon} from '../support/assets.mjs'

test('lip coordinates cover the seam, follow each rim and exclude the body',{skip:skipWithoutAddon('portrait/lip-scan/height.r8')},async()=>{
  const {anchor}=await readEpic({bytes:readFileSync(resolveAsset('public/epic/form-v1.bin'))})
  const band=lipField({anchor,engine:'epic'})
  assert.equal(band.count,anchor.length/3)
  assert.ok(band.array.every(Number.isFinite))
  assert.ok(band.getX(12691)>6)
  assert.ok(Math.abs(band.getY(12691))<.02)
  for(const [id,sign] of [[12104,1],[2878,-1]]){
    assert.ok(Math.abs(band.getX(id))<.01)
    assert.ok(Math.abs(band.getY(id)-sign)<.01)
  }
  for(let i=24049;i<band.count;i++)assert.equal(band.getX(i),-24)
  const scan=readFileSync(addonPath('portrait/lip-scan/height.r8'))
  assert.equal(scan.length,512*256)
  assert.ok(scan.some(v=>v>152)&&scan.some(v=>v<104))
})
