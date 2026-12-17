// Package the four-way review as a single local HTML file.
import {readFile,writeFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'

const [dir,path]=process.argv.slice(2)
if(!dir||!path?.endsWith('.html'))throw Error('Supply the four-way capture directory and HTML output path.')
const source=resolve(dir,'dynamic.mp4')
const movie=JSON.parse(execFileSync('ffprobe',['-v','error','-show_entries','stream=codec_name,width,height,nb_frames,avg_frame_rate',
  '-of','json',source])).streams
assert.equal(movie.length,1)
const {codec_name,width,height,nb_frames,avg_frame_rate}=movie[0]
assert.deepEqual([codec_name,width,height,nb_frames,avg_frame_rate],['h264',1920,2048,'150','30/1'])
const centers=JSON.parse(await readFile(resolve(dir,'centers.json')))
assert(centers.length===150&&centers.every(pair=>pair.length===2&&pair.every(point=>point.length===2&&point.every(Number.isFinite))))
const base=new URL('./game-comparison.html',import.meta.url)
const template=await readFile(base,'utf8')
const script=await readFile(new URL('game-comparison.js',base),'utf8')
const hash=createHash('sha256').update(script).digest('base64')
const result=template.replace('{{HASH}}',hash).replace('{{CENTERS}}',JSON.stringify(centers))
  .replace('{{SCRIPT}}',()=>script).replace('{{VIDEO}}',await readFile(source,'base64'))
await writeFile(path,result)
