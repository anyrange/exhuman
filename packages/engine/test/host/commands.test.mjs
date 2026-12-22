import assert from 'node:assert/strict'
import test from 'node:test'
import {allCommands} from '@exhuman/contracts'
import {engineCommands, runCommand} from '../../src/commands/index.ts'

test('the engine implements exactly the commands the contract runs in the page', () => {
  const inPage = allCommands.filter(c => c.runsIn === 'page').map(c => c.name)
  assert.deepEqual([...engineCommands].sort(), inPage.sort())
})

test('a command waits until the engine is idle', async () => {
  const calls = []
  const h = {idle: async () => calls.push('idle'), get ctx() { calls.push('ctx'); throw Error('stop') }}
  await assert.rejects(() => runCommand(h, 'body.params', {}), /stop/)
  assert.deepEqual(calls, ['idle', 'ctx'])
  await assert.rejects(() => runCommand(h, 'body.nothing', {}), /Unknown engine command "body.nothing"/)
})
