import {resolveAsset,resolveTable} from './epic-paths.mjs'
import tables from './epic-tables.json' with {type:'json'}
import {createHash} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {build} from 'esbuild'

// package.json names catalog entries; the installed versions are in the lockfile.
const lockfile=['pnpm-lock.yaml',fileURLToPath(new URL('../../pnpm-lock.yaml',import.meta.url))]

async function inputs(root,entryPoints){
  const {metafile}=await build({
    absWorkingDir:root,entryPoints,
    bundle:true,packages:'external',format:'esm',metafile:true,write:false,outdir:'out'
  })
  return [...Object.keys(metafile.inputs),'package.json']
}

async function versions(root,watch,files,privateInputs=new Map()){
  const hash=createHash('sha256'),body=createHash('sha256')
  for(const file of [...files,...privateInputs.keys()].sort()){
    const path=privateInputs.get(file)??resolve(root,file)
    // Vite resolves watched files as imports in dev. A Companion install
    // can leave the optional unpacked paths absent. Keep their hash marker.
    let bytes
    try{bytes=await readFile(path)}catch(error){
      if(error.code!=='ENOENT'||!privateInputs.has(file))throw error
    }
    if(bytes)watch(path)
    else bytes=Buffer.from('unavailable')
    const header=file+'\0'+bytes.length+'\0'
    hash.update(header).update(bytes)
    // Separate worker data versions so a hair solver update can reuse
    // stitched body sections and expensive final garment trajectories.
    if(!file.startsWith('src/hair-studio/')&&file!=='src/motion/sitting-hair.ts'&&
      file!=='src/motion/preview-rest-settings.ts')body.update(header).update(bytes)
  }
  return {hash:hash.digest('hex'),bodyVersion:body.digest('hex')}
}

// exhuman ships without the native cloth solver (packages/setup/cloth-unavailable.mjs),
// so there are no solver sources to version.
async function clothVersions(){
  return {'/api/clothing/nedo/garment':'unavailable','/api/clothing/bake':'unavailable'}
}

// Section workers are created by URL. Include the common layout contract
// explicitly so both body caches follow codec changes across worker splits.
async function previewVersions(root,watch,web=false){
  const files=await inputs(root,['src/motion/section-worker.ts','src/motion/preview-worker.ts',
    'src/motion/preview-input.ts','src/motion/preview-layout.ts'])
  // The generated data and the source modules that load it are distinct inputs.
  const pack=new Map(tables.map(key=>['Tables/'+key,resolveTable('src/'+key)]))
  pack.set('Runtime/motion/Idle.fmo',resolveAsset('public/motion/Idle.fmo'))
  return versions(root,watch,files,new Map([lockfile,...web?[]:pack]))
}
export const previewVersion=async(root,watch)=>(await previewVersions(root,watch)).hash

// A single version module is shared with the editor. Existing dev servers
// expose just the default export, so both consumers can read those too.
export function previewVersionPlugin(web=false){
  const id='virtual:dynamic-version'
  let root
  return {
    name:'dynamic-version',
    configResolved(config){root=config.root},
    resolveId(source){if(source===id)return '\0'+source},
    async load(source){
      if(source!=='\0'+id)return
      const watch=path=>this.addWatchFile(path)
      const [{hash,bodyVersion},{hash:lockVersion},cloth]=await Promise.all([
        previewVersions(root,watch,web),
        inputs(root,['src/hair-studio/locks/build.ts']).then(files=>versions(root,watch,files,new Map([lockfile]))),
        clothVersions()
      ])
      return 'export default '+JSON.stringify(hash)+'\nexport const bodyVersion='+JSON.stringify(bodyVersion)+
        '\nexport const lockVersion='+JSON.stringify(lockVersion)+
        '\nexport const clothVersions='+JSON.stringify(cloth)
    }
  }
}
