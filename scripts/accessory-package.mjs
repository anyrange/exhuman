// Produce reviewable catalog metadata for an exported package. Never install,
// approve or publish a file just because its shape is valid.
import {readFile,stat} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {parseAccessories,maxAccessoryBytes} from '../src/content/accessories.js'
import {manifestBytes} from '../services/content-catalog.mjs'

const [path,...extra]=process.argv.slice(2)
if(!path||extra.length)throw Error('Provide one .accessories.json file.')
const info=await stat(path)
if(!info.isFile()||info.size>maxAccessoryBytes)throw Error('Choose a package up to 128 KB.')
const input=await readFile(path)
const {id,title,version,designs}=parseAccessories(new TextDecoder('utf-8',{fatal:true}).decode(input))
const pin=bytes=>({bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')})
const record=pin(input)
const revision=pin(Buffer.from(manifestBytes({id,version},[record])))
const key='Addons/accessories/'+id+'-v'+version+'.json'
console.log(JSON.stringify({
  inventory:{[key]:{group:id,...record}},
  catalog:{id,title,version,revision:revision.bytes+'-'+revision.sha256,keys:[key],distributable:false,
    publisher:'',terms:'',license:'',use:designs.map(d=>d.name).join(', ')}
},null,2))
