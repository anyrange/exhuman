import {resolveAsset} from '../../services/epic-paths.mjs'
import {readFile} from 'node:fs/promises'
import {readEpic} from '../../src/epic/archive.js'
import {createShape} from '../../src/epic/shape.js'
console.time('load')
const data=await readEpic({bytes:await readFile(resolveAsset('public/epic/form-v1.bin'))})
const a=createShape(data)
console.timeEnd('load')
console.log('variables',a.fitter.D,'step sizes',a.fitter.steps.map(a=>a.length))
console.log('tapes',data.contours.map(({name},i)=>name+':'+a.neutral[i].toFixed(2)).join(', '))
const tests=[{28:-2},{28:2},{27:-2},{27:2},{29:-2},{29:2},{0:176,1:85,4:61,6:76,7:91,11:48,13:33,27:-1.4,28:1.7,29:.3}]
for(const t of tests){
  const m=a.fit(t,{...JSON.parse(process.argv[2]||'{}')})
  console.log(Object.values(t).join(','),m.values.map(x=>x.toFixed(1)).join(' '),'max',Math.max(...m.raw.map(Math.abs)).toFixed(2))
}
const target=tests.at(-1)
const t=performance.now()
for(let i=0;i<20;i++)a.fit(target)
console.log('mean',((performance.now()-t)/20).toFixed(1),'ms')
