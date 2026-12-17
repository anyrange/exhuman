import {z} from 'zod'

import {mcpPorts} from '../../companion/ports.mjs'
export const port=mcpPorts[0]
export const endpoint='/humanoit/v1'
export const pairInput=z.strictObject({code:z.uuidv4(),port:z.literal(mcpPorts).optional()})
const color=z.string().regex(/^#[0-9a-fA-F]{6}$/)
const garment=z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/)

// Both the MCP host and the editor validate this contract. Nothing on
// this channel accepts a file, selector, expression, URL or arbitrary patch.
export const commands={
  humanoit_inspect:{
    description:'Check access, active panel, hair and garment IDs and colors. No filenames or images.',
    inputSchema:z.strictObject({}),readOnly:true
  },
  humanoit_open_panel:{
    description:'Bring one editor panel into view. Requires control.',
    inputSchema:z.strictObject({panel:z.enum(['Body','Hair','Clothing'])})
  },
  humanoit_set_hair_color:{
    description:'Tint the applied hairstyle with a #RRGGBB color. Undoable. Requires control.',
    inputSchema:z.strictObject({color})
  },
  humanoit_set_garment_color:{
    description:'Dye the whole garment, including all regions. Use the ID from inspect. Undoable. Requires control.',
    inputSchema:z.strictObject({garment,color})
  }
}

export const hello=z.strictObject({nonce:z.uuidv4()})
export const proof=z.strictObject({signature:z.string().regex(/^[0-9a-f]{64}$/)})
export const request=z.strictObject({id:z.uuidv4(),name:z.enum(Object.keys(commands)),args:z.unknown()})
export const state=z.strictObject({
  access:z.enum(['inspect','control']),panel:z.string().max(40),engine:z.enum(['epic','momentum']),
  busy:z.boolean(),hairColor:color.nullable(),garments:z.array(z.strictObject({id:garment,color})).max(32)
})
export const reply=z.union([
  z.strictObject({id:z.uuidv4(),result:state}),
  z.strictObject({id:z.uuidv4(),error:z.string().max(180)})
])

// Both sides prove possession of the one-time code. Neither sends it on
// the socket. Bind the two proofs to different roles and a fresh challenge.
export async function sign(code,nonce,role){
  const utf8=new TextEncoder()
  const key=await crypto.subtle.importKey('raw',utf8.encode(code),{name:'HMAC',hash:'SHA-256'},false,['sign'])
  const data=await crypto.subtle.sign('HMAC',key,utf8.encode(endpoint+'/'+role+'/'+nonce))
  return Array.from(new Uint8Array(data),n=>n.toString(16).padStart(2,'0')).join('')
}
