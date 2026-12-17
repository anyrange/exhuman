// Portable local benchmark and viewer with a self-contained game package.
// The HTML contains no project, editable hair archive, external JS, or fonts.
import {readFile,writeFile,stat} from 'node:fs/promises'
import {resolve,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
import {build} from 'esbuild'
import {createHash} from 'node:crypto'

const [sample,path]=process.argv.slice(2)
if(!sample||!path||!sample.endsWith('.zip')||!path.endsWith('.html'))
  throw Error('Use node scripts/hair-studio/game-viewer.mjs game.zip demo.html')
const info=await stat(sample)
if(!info.isFile()||info.size>64*1024*1024)throw Error('Choose a game ZIP up to 64 MiB.')
const dir=dirname(fileURLToPath(import.meta.url))
const html=await readFile(resolve(dir,'game-lab.html'),'utf8')
const {outputFiles}=await build({entryPoints:[resolve(dir,'game-lab.js')],
  bundle:true,write:false,minify:true,legalComments:'eof',target:'es2022',format:'iife'})
const code=outputFiles[0].text.replaceAll(/<\/script/gi,'<\\/script')
const zip=await readFile(sample,'base64')
const entry='<script type="module" src="./game-lab.js"></script>'
if(!html.includes(entry))throw Error('Unexpected game lab entry point')
const sha=createHash('sha256').update(code).digest('base64')
const offline=html.replace("script-src 'self'", "script-src 'sha256-"+sha+"'")
await writeFile(path,offline.replace(entry,()=>'<script id="game-example" type="application/octet-stream">'+zip+
  '</script><script>'+code+'</script>'))
