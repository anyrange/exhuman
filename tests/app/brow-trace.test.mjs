import test from 'node:test'
import assert from 'node:assert/strict'
import {traceBrow,browFrame} from '../../src/app/auto-align/brow-trace.js'

function fixture(reverse=false,mode='visible'){
  const width=400,height=240,ratio=width/height
  const data=new Uint8ClampedArray(width*height*4)
  const point=(x,y)=>({x:(x+.5-width/2)/height,y:.5-(y+.5)/height,confidence:1})
  const points=Array.from({length:478},()=>point(200,100))
  points[33]=point(50,140);points[263]=point(350,140)
  for(const [side,chains] of [[-1,[[107,66,105,63,70],[55,65,52,53,46]]],[1,[[336,296,334,293,300],[285,295,282,283,276]]]]){
    for(const [j,chain] of chains.entries())chain.forEach((id,i)=>{
      points[id]=point(200+side*(35+i*29),82+j*14)
    })
  }
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const dx=Math.abs(x-200)
    let rgb=[190,142,114]
    if(mode!=='blank'&&dx>26&&dx<160&&y>=82&&y<97)rgb=[53,41,38]
    if(mode==='wide'&&dx>26&&dx<160&&y>=70&&y<108)rgb=[44,31,28]
    if(mode==='hidden'&&y<100)rgb=[30,27,24]
    if(mode==='visible'&&dx>78&&dx<106&&y<128)rgb=x<200?[37,33,30]:[160,52,21]
    data.set([...rgb,255],4*(y*width+(reverse?width-1-x:x)))
  }
  return {points,retry:false,photo:{data,width,height,ratio,reverse:false}}
}
test('rejects fringe and colored locks while recovering the two clean sections',()=>{
  const d=fixture(),f=browFrame(d)
  for(const side of [0,1]){
    const p=traceBrow(d.photo,f,side)
    assert.ok(p.length>15&&p.some(q=>q.i<9)&&p.some(q=>q.i>22))
    assert.ok(p.every(q=>(q.i<13||q.i>18)&&Math.abs(q.width-15)<=2))
  }
})
test('a broad band bracketed by skin still gives a continuous trace',()=>{
  const d=fixture(false,'wide')
  for(const i of [0,1]){
    const rows=traceBrow(d.photo,browFrame(d),i)
    assert.ok(rows.length>=28&&rows.every(p=>Math.abs(p.width-38)<3))
  }
})
test('uniform and fully obscured references supply no brow targets',()=>{
  for(const mode of ['hidden','blank']){
    const d=fixture(false,mode)
    for(const i of [0,1])assert.deepEqual(traceBrow(d.photo,browFrame(d),i),[])
  }
})
test('retry reverses detector handedness without swapping anatomical edits',()=>{
  const d=fixture(true)
  d.retry=d.photo.reverse=true
  for(const pair of [[33,263],[107,336],[66,296],[105,334],[63,293],[70,300],[55,285],[65,295],[52,282],[53,283],[46,276]]){
    const [a,b]=pair
    ;[d.points[a],d.points[b]]=[d.points[b],d.points[a]]
  }
  const f=browFrame(d)
  for(const i of [0,1]){
    const rows=traceBrow(d.photo,f,i)
    assert.ok(rows.length>15)
    assert.ok(rows.every(q=>(f.image(q.u,q.y)[0]>200)===(i===0)))
  }
})
