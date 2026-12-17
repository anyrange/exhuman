import {readFile} from 'node:fs/promises'
import {McpServer} from '@modelcontextprotocol/sdk/server/mcp.js'
import {StdioServerTransport} from '@modelcontextprotocol/sdk/server/stdio.js'
import {commands,pairInput,state} from '../src/automation/protocol.js'
import {createBridge} from './bridge.mjs'

const bridge=createBridge(process.argv[2])
const guide=await readFile(new URL('./SKILL.md',import.meta.url),'utf8')
const server=new McpServer({name:'humanoit',version:'0.1.0'},{instructions:guide})
server.registerResource('guide','humanoit://guide',{mimeType:'text/markdown'},async uri=>({
  contents:[{uri:uri.href,mimeType:'text/markdown',text:guide}]
}))
server.registerPrompt('humanoit',{description:'How to work with a paired editor'},()=>({
  messages:[{role:'user',content:{type:'text',text:guide}}]
}))

function register(name,config,run){
  server.registerTool(name,config,async(input,{signal})=>{
    if(process.env.HUMANOIT_MCP_DEBUG==='1')console.error('[humanoit]',name)
    try{
      const result=await run(input,signal)
      return {content:[{type:'text',text:JSON.stringify(result)}],structuredContent:result}
    }catch(e){return {isError:true,content:[{type:'text',text:e.message}]}}
  })
}
register('humanoit_pair',{description:'Pair this MCP client with one enabled Humanoit tab using its short-lived code.',inputSchema:pairInput},
  async({code,port},signal)=>{await bridge.pair(code,signal,port);return {connected:true}})
for(const [name,{description,inputSchema,readOnly=false}] of Object.entries(commands)){
  register(name,{description,inputSchema,outputSchema:state,annotations:{readOnlyHint:readOnly,destructiveHint:false,openWorldHint:false}},
    (args,signal)=>bridge.call(name,args,signal))
}
process.stdin.once('end',()=>bridge.close())
server.server.onclose=()=>bridge.close()
await server.connect(new StdioServerTransport())
