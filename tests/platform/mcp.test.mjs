import assert from 'node:assert/strict'
import {once} from 'node:events'
import {createServer} from 'node:net'
import test from 'node:test'
import {WebSocket} from 'ws'
import {createBridge,editorOrigin} from '../../mcp/bridge.mjs'
import {runEditorCommand} from '../../src/automation/editor.js'
import {sign,endpoint} from '../../src/automation/protocol.js'

const origin='http://127.0.0.1:5850'
test('the bridge accepts one exact trusted origin and only a valid one-time proof',async t=>{
  for(const url of ['http://example.org','https://example.org/path','https://user@example.org','null','file:///','*'])
    assert.throws(()=>editorOrigin(url))
  assert.equal(editorOrigin('https://studio.example.org'),'https://studio.example.org')
  const server=createServer()
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const port=server.address().port
  await new Promise(resolve=>server.close(resolve))
  const bridge=createBridge(origin,port)
  t.after(()=>bridge.close())
  const url='ws://127.0.0.1:'+port+endpoint
  const code=crypto.randomUUID()
  const rejected=assert.rejects(bridge.pair(code),/Invalid pairing/)
  const other=new WebSocket(url,{origin:'https://other.example.org'})
  const [err]=await once(other,'error')
  assert.match(err.message,/401/)
  const socket=new WebSocket(url,{origin})
  await once(socket,'open')
  const nonce=crypto.randomUUID()
  socket.send(JSON.stringify({nonce}))
  const [message]=await once(socket,'message')
  assert.equal(JSON.parse(message).signature,await sign(code,nonce,'bridge'))
  // Reflecting the bridge proof cannot authenticate an editor.
  socket.send(message.toString())
  await rejected
  assert.throws(()=>bridge.call('humanoit_inspect',{}),/pair/)
})

test('commands expose a bounded snapshot, reject hidden capabilities and respect access and modal state',t=>{
  const original=globalThis.document
  let modal=false
  globalThis.document={querySelector:()=>modal}
  t.after(()=>{if(original)globalThis.document=original;else delete globalThis.document})
  const ctx={s:{engine:'epic',name:'private',look:{hair:'studio',hairColor:'#ff0011'},attachments:{file:'secret'}},
    tab:'Body',edit:fn=>fn(ctx.s),switchTab:name=>{ctx.tab=name}}
  const inspect=()=>runEditorCommand(ctx,'inspect','humanoit_inspect',{})
  const change=args=>runEditorCommand(ctx,'control','humanoit_set_hair_color',args)
  assert.deepEqual(inspect(),{access:'inspect',panel:'Body',busy:false,engine:'epic',hairColor:'#ff0011',garments:[]})
  assert.throws(()=>runEditorCommand(ctx,'inspect','humanoit_open_panel',{panel:'Hair'}),/Inspect only/)
  assert.throws(()=>runEditorCommand(ctx,'control','constructor',{}),/Unknown/)
  assert.throws(()=>runEditorCommand(ctx,'control','humanoit_open_panel',{panel:'Settings'}),/Invalid/)
  assert.throws(()=>change({color:'#123456',extra:true}),/Invalid/)
  assert.throws(()=>change({color:'red'}),/Invalid/)
  modal=true
  assert.equal(inspect().busy,true)
  assert.throws(()=>change({color:'#123456'}),/Finish/)
  modal={matches:selector=>selector==='.settings-window'}
  assert.throws(()=>change({color:'#123456'}),/Close Settings/)
  modal=false
  ctx.hairPreview=true
  assert.equal(inspect().busy,true)
  assert.throws(()=>change({color:'#123456'}),/hair preview/)
  ctx.hairPreview=false
  assert.equal(change({color:'#123456'}).hairColor,'#123456')
  ctx.s.look.hair='none'
  assert.throws(()=>change({color:'#123456'}),/Apply/)
})
