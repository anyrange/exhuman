// Maintainer command. Build and audit in isolation before asking the locally
// authenticated Railway CLI for credentials. Never source a project .env.
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {copyFile,mkdir,mkdtemp,readFile,realpath,rename,rm,unlink} from 'node:fs/promises'
import {resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {build as bundle} from 'esbuild'
import {build} from 'vite'
import {companionObject,hostedObjects} from '../deploy/bucket.mjs'
import {companionDownloads} from '../services/web-downloads.mjs'

const origin='https://humanoit.dev'
const target='output/railway'
const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
export function credentials(){
  // exec errors and parse errors can contain stdout. Never forward either.
  try{
    const railway=(...args)=>JSON.parse(execFileSync('railway',[...args,'--json'],{
      stdio:['ignore','pipe','pipe'],encoding:'utf8',timeout:30000
    }))
    if(railway('status').name==='Humanoit')
      return railway('bucket','credentials','--environment','production','--bucket','companion')
  }catch{}
  throw Error('Check Railway CLI login, project link (Humanoit) and the companion bucket in production.')
}

export async function publishArchive(object,item,bytes,request=fetch){
  if(bytes.length!==item.size||sha(bytes)!==item.sha256)throw Error('Release file changed before upload.')
  const head=await object.request('HEAD')
  if(head.status===404){
    const upload=await object.request('PUT',{body:bytes,headers:{
      'Content-Type':item.contentType||'application/zip','If-None-Match':'*','x-amz-content-sha256':item.sha256
    }})
    if(!upload.ok&&upload.status!==412)throw Error('Release upload failed (HTTP '+upload.status+').')
  }else if(!head.ok)throw Error('Cannot check release object (HTTP '+head.status+').')
  // Verify what a real installer receives, including the presigned GET path.
  const received=await request(await object.location('GET'),{redirect:'error',signal:AbortSignal.timeout(60000)})
  if(!received.ok)throw Error('Release read-back failed (HTTP '+received.status+').')
  if(Number(received.headers.get('content-length'))!==item.size||sha(new Uint8Array(await received.arrayBuffer()))!==item.sha256)
    throw Error('Railway object does not match the local build. No existing release was replaced.')
}

async function stageRelease(stage){
  const web=stage+'/output/web'
  process.env.HUMANOIT_EDITOR_ORIGIN=origin
  await build({mode:'web',envFile:false,logLevel:'warn',build:{outDir:web,copyPublicDir:false}})
  execFileSync(process.execPath,['scripts/package-audit.mjs','--release-web',web],{stdio:'inherit'})
  let bytes,manifest
  await companionDownloads(({fileName,source})=>{
    if(fileName.endsWith('.zip'))bytes=source
    else manifest=JSON.parse(source)
  },resolve(web+'/companion'))
  const [item]=manifest.downloads
  if(manifest.downloads.length!==1||item.platform!=='cli'||!item.installerSha256||!bytes)throw Error('Expected only the CLI installer.')
  // The Docker context contains the editor and manifest, never the ZIP or checkout.
  await unlink(web+'/companion/'+item.file)
  const license=await readFile('node_modules/aws4fetch/LICENSE','utf8')
  await bundle({entryPoints:['deploy/web.mjs'],outfile:stage+'/deploy/web.mjs',
    platform:'node',target:'node22.12',format:'esm',bundle:true,
    banner:{js:'/*! aws4fetch\n'+license+' */'},define:{'process.env.HUMANOIT_RAILWAY_DOWNLOADS':'"1"'}})
  await copyFile('deploy/Dockerfile.web',stage+'/Dockerfile')
  return {item,bytes}
}

async function release(dryRun){
  await mkdir('output',{recursive:true})
  if(await realpath('output')!==resolve('output'))throw Error('Unexpected linked output directory.')
  const stage=await mkdtemp('output/.railway-')
  try{
    const {item,bytes}=await stageRelease(stage)
    console.log(origin+' · '+item.file+' · '+item.size+' bytes · SHA-256 '+item.sha256)
    if(dryRun)return console.log('Dry run complete. No Railway access or changes to the previous release.')
    const object=companionObject(credentials(),item.file)
    await publishArchive(object,item,bytes)
    console.log('Verified Humanoit / production / companion / '+object.key)
    // Preserve the last successful preview if a build or upload fails.
    const old=stage+'-previous'
    let previous=false
    try{
      if(await realpath(target)!==resolve(target))throw Error('Unexpected linked release directory.')
      await rename(target,old)
      previous=true
    }catch(error){if(error.code!=='ENOENT')throw error}
    try{await rename(stage,target)}
    catch(error){if(previous)await rename(old,target);throw error}
    if(previous)await rm(old,{recursive:true})
    console.log('Prepared '+target+'. Run npm run preview:railway to test. No site was deployed.')
  }finally{await rm(stage,{recursive:true,force:true})}
}

async function preview(){
  const {webServer}=await import(pathToFileURL(resolve(target,'deploy/web.mjs'))).catch(error=>{
    if(error.code==='ERR_MODULE_NOT_FOUND')throw Error('No prepared site. Publish Companion before starting the preview.')
    throw error
  })
  const manifest=JSON.parse(await readFile(target+'/output/web/companion/manifest.json','utf8'))
  webServer(hostedObjects(credentials(),manifest.downloads[0].file)).listen(5872,'127.0.0.1',()=>console.log('Railway preview at http://localhost:5872/editor'))
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const args=process.argv.slice(2)
  if(args.length>1||args.length&&!['--dry-run','--preview'].includes(args[0]))throw Error('Expected --dry-run or --preview.')
  const work=args[0]==='--preview'?preview():release(args[0]==='--dry-run'||process.env.npm_config_dry_run==='true')
  work.catch(error=>{console.error(error.message);process.exitCode=1})
}
