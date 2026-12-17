// Verify the web CLI and optional native builds without accepting arbitrary paths.
import {createHash} from 'node:crypto'
import {readFile,realpath} from 'node:fs/promises'
import {resolve} from 'node:path'
import {unzipSync} from 'fflate'

export async function companionDownloads(emit,root=resolve('output/companion')){
  const downloads=[]
  let manifest
  try{manifest=JSON.parse(await readFile(resolve(root,'manifest.json'),'utf8'))}
  catch(error){if(error.code!=='ENOENT')throw error}
  if(manifest){
    if(manifest.protocol!==1||!Array.isArray(manifest.downloads))throw Error('Invalid companion manifest.')
    for(const {platform,arch,file,label,size,sha256,installerSha256} of manifest.downloads){
      const target=platform+'-'+arch
      const expected=target==='cli-any'&&typeof sha256==='string'&&/^[a-f0-9]{64}$/.test(sha256)
        ?'humanoit-companion-cli-'+sha256.slice(0,16)+'.zip'
        :['macos-arm64','macos-x64','windows-x64'].includes(target)?'humanoit-companion-'+target+'.zip':null
      if(!expected||file!==expected||typeof label!=='string'||downloads.some(item=>item.file===file))
        throw Error('Unexpected companion download.')
      const path=resolve(root,file)
      if(await realpath(path)!==path)throw Error('Unexpected companion path.')
      const bytes=await readFile(path)
      if(bytes.length!==size||createHash('sha256').update(bytes).digest('hex')!==sha256)
        throw Error('Invalid companion archive '+file)
      if(installerSha256!==undefined){
        const name='Humanoit Companion/install.mjs'
        if(target!=='cli-any'||typeof installerSha256!=='string'||!/^[a-f0-9]{64}$/.test(installerSha256))
          throw Error('Invalid restart checksum.')
        const entry=unzipSync(bytes,{filter:item=>item.name===name&&item.originalSize<=16*1024*1024})[name]
        if(!entry||createHash('sha256').update(entry).digest('hex')!==installerSha256)
          throw Error('Invalid Companion restart entry point.')
      }
      emit({type:'asset',fileName:'companion/'+file,source:bytes})
      downloads.push({platform,arch,file,label,size,sha256,installerSha256})
    }
  }
  emit({type:'asset',fileName:'companion/manifest.json',source:JSON.stringify({protocol:1,downloads})})
}
