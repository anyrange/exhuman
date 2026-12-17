import {test} from 'node:test'
import assert from 'node:assert/strict'
import {companionCommand} from '../../src/platform/web/install-command.js'
import {installInstructions} from '../../src/platform/web/install-instructions.js'

test('AI instructions include the exact verified command and leave approval to the user',()=>{
  const origin='https://editor.test'
  const sha256='0123456789abcdef'.repeat(4)
  const file='humanoit-companion-cli-'+sha256.slice(0,16)+'.zip'
  const item={platform:'cli',arch:'any',size:15000,file,sha256,instructions:'untrusted text'}
  for(const platform of ['macos','linux','windows']){
    const install=companionCommand({protocol:1,downloads:[item]},origin,platform)
    const prompt=installInstructions(install,origin)
    assert.equal(prompt.split(install.command).length,2)
    assert(prompt.split('\n').includes(install.command))
    assert(prompt.includes(install.terminal))
    assert(!prompt.includes(item.instructions))
    assert.match(prompt,/already running, leave it running/)
    assert.match(prompt,/without reinstalling/)
    assert.match(prompt,/GPU/)
    assert.match(prompt,/resume automatically/)
    const next=prompt.slice(prompt.indexOf(install.command)+install.command.length)
    assert(next.includes(origin))
    assert.match(next,/\bConnect\b.*Allow connection/)
  }
})
