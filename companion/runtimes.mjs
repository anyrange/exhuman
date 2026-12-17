import {execFile} from 'node:child_process'
import {createHash} from 'node:crypto'
import {createReadStream,createWriteStream} from 'node:fs'
import {copyFile,mkdir,mkdtemp,readFile,rename,rm,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {pipeline} from 'node:stream/promises'
import {fileURLToPath} from 'node:url'
import {promisify} from 'node:util'
import {unzipSync} from 'fflate'

// From https://nodejs.org/dist/v24.24.0/SHASUMS256.txt. Validate even cached
// archives before extracting code. Only ship the executable and its notices.
const version='v24.24.0'
const cache=fileURLToPath(new URL('../output/companion-runtimes/',import.meta.url))
export const targets=[
  {platform:'macos',arch:'arm64',label:'Mac · Apple silicon',sha256:'a729e07b7a04780eaf657544ab0a6d6c25a64a06f835cbc4caf50d9fe4126e14'},
  {platform:'macos',arch:'x64',label:'Mac · Intel',sha256:'584e8ea7a28ae61bd74d550c23883026b6febf7c0def35588a0ff62128875272'},
  {platform:'windows',arch:'x64',label:'Windows · x64',sha256:'97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc'}
]

export async function digest(file){
  const hash=createHash('sha256')
  for await(const data of createReadStream(file))hash.update(data)
  return hash.digest('hex')
}

async function acquire(file,expected,work){
  const archive=join(cache,file)
  try{
    if(await digest(archive)===expected)return archive
  }catch(e){if(e.code!=='ENOENT')throw e}
  console.log('Downloading '+file)
  const response=await fetch('https://nodejs.org/dist/'+version+'/'+file,{redirect:'error',signal:AbortSignal.timeout(180000)})
  if(!response.ok)throw Error('Could not download '+file+' (HTTP '+response.status+')')
  const temp=join(work,file)
  await pipeline(response.body,createWriteStream(temp))
  if(await digest(temp)!==expected)throw Error('Node.js checksum mismatch for '+file)
  await rename(temp,archive)
  return archive
}

export async function installRuntime(stage,{platform,arch,sha256}){
  const windows=platform==='windows'
  const dir='node-'+version+'-'+(windows?'win':'darwin')+'-'+arch
  await mkdir(cache,{recursive:true})
  const work=await mkdtemp(join(cache,'.node-'))
  try{
    const archive=await acquire(dir+(windows?'.zip':'.tar.gz'),sha256,work)
    await mkdir(join(stage,'bin'),{recursive:true})
    if(windows){
      const entries=unzipSync(await readFile(archive),{filter:({name})=>name===dir+'/node.exe'||name===dir+'/LICENSE'})
      await writeFile(join(stage,'bin/node.exe'),entries[dir+'/node.exe'])
      await writeFile(join(stage,'bin/LICENSE'),entries[dir+'/LICENSE'])
    }else{
      await promisify(execFile)('tar',['-xzf',archive,'-C',work,dir+'/bin/node',dir+'/LICENSE'])
      await copyFile(join(work,dir,'bin/node'),join(stage,'bin/node'))
      await copyFile(join(work,dir,'LICENSE'),join(stage,'bin/LICENSE'))
    }
  }finally{
    await rm(work,{recursive:true,force:true})
  }
}
