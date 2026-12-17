import {test} from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {createServer} from 'node:net'
import {readFile} from 'node:fs/promises'
import {chooseBridgePort} from '../../companion/main.mjs'
import {mcpPorts} from '../../companion/ports.mjs'
import {pairInput} from '../../src/automation/protocol.js'

test('MCP skips occupied ports without contacting the other application',async t=>{
  const occupied=createServer(()=>assert.fail('Unexpected connection'))
  occupied.listen(0,'127.0.0.1')
  await once(occupied,'listening')
  t.after(()=>occupied.close())
  const busy=occupied.address().port
  assert.equal(await chooseBridgePort([busy]),undefined)
  const spare=createServer()
  spare.listen(0,'127.0.0.1')
  await once(spare,'listening')
  const free=spare.address().port
  await new Promise(resolve=>spare.close(resolve))
  assert.equal(await chooseBridgePort([busy,free]),free)
})

test('the MCP input schema and static site only accept known WebSocket ports',async()=>{
  const code=crypto.randomUUID()
  const csp=await readFile('deploy/web.mjs','utf8')
  assert.deepEqual([...csp.matchAll(/ws:\/\/127\.0\.0\.1:(\d+)/g)].map(m=>Number(m[1])),mcpPorts)
  pairInput.parse({code})
  for(const port of mcpPorts)pairInput.parse({code,port})
  for(const port of [80,5868,'5867',0,65536])assert.equal(pairInput.safeParse({code,port}).success,false)
})
