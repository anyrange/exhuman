// Build the offline experiment from the same physics module as Hair Studio.
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {resolve,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'
import {build} from 'esbuild'
import assert from 'node:assert/strict'

const root=fileURLToPath(new URL('../../',import.meta.url))
const source=resolve(dirname(fileURLToPath(import.meta.url)),'friction-lab')
const target=resolve(process.argv[2]||resolve(root,'output/Hair 2026-12-14/Ribbon.html'))
assert(target.endsWith('.html'),'Use node scripts/hair-studio/friction-viewer.mjs [output.html]')
const html=await readFile(source+'.html','utf8')
const fontDir=resolve(root,'node_modules/@fontsource-variable/geist')
const font=await readFile(resolve(fontDir,'files/geist-latin-wght-normal.woff2'),'base64')
const license=await readFile(resolve(fontDir,'LICENSE'),'utf8')
const css='@font-face{font-family:Geist;src:url(data:font/woff2;base64,'+font+') format("woff2");font-weight:100 900}\n'+await readFile(source+'.css','utf8')
const {outputFiles}=await build({entryPoints:[source+'.js'],write:false,bundle:true,format:'iife',target:'es2022',minify:true})
const script=outputFiles[0].text.replaceAll(/<\/script/gi,'<\\/script')
const hash=s=>"'sha256-"+createHash('sha256').update(s).digest('base64')+"'"
const offline=html.replace(/style-src 'self'/,'style-src '+hash(css)).replace(/script-src 'self'/,'script-src '+hash(script))
  .replace('<link rel="stylesheet" href="friction-lab.css">',()=>'<!-- '+license+' -->\n<style>'+css+'</style>')
  .replace('<script type="module" src="friction-lab.js"></script>',()=>'<script>'+script+'</script>')
assert(offline.includes(script)&&offline.includes(css),'Missing offline script or styles')
await mkdir(dirname(target),{recursive:true})
await writeFile(target,offline)
console.log((Buffer.byteLength(offline)/1024).toFixed(1)+' KiB · '+target)
