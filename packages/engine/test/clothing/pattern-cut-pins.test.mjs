import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createPattern,cutPanel,meshPattern,outline} from '../../src/clothing/pattern.ts'

const panelBounds=panel=>{
  const path=outline(panel),x=path.map(p=>p.x),y=path.map(p=>p.y)
  return {x:Math.min(...x),y:Math.min(...y),w:Math.max(...x)-Math.min(...x),h:Math.max(...y)-Math.min(...y)}
}

test('pins on the outline stay with the piece they hold after a cut',()=>{
  const held=p=>{
    const {pins:[i],positions}=meshPattern(p)
    return positions.slice(3*i,3*i+3)
  }
  const corners=[[215,30],[515,30],[515,350],[215,350]]
  const sides=[[290,30],[440,30],[515,110],[515,270],[440,350],[290,350],[215,270],[215,110]]
  const inside=[[290,110],[440,110],[440,270],[290,270]]
  for(const cut of [[{edge:0,t:.5},{edge:2,t:.5}],[{edge:1,t:.5},{edge:3,t:.5}]])for(const [x,y] of [...corners,...sides,...inside]){
    const p=createPattern('custom')
    p.panels[0].points[0].pin=false
    p.pins=[{panel:'front',x,y}]
    const before=held(p)
    cutPanel(p,'front',...cut)
    const b=panelBounds(p.panels.find(panel=>panel.id===p.pins[0].panel))
    assert.ok(x>=b.x&&x<=b.x+b.w&&y>=b.y&&y<=b.y+b.h,'pin '+x+', '+y+' moved to '+p.pins[0].panel)
    // Side pins snap to the nearest stitch, which a cut can respace.
    if(!sides.some(q=>q[0]===x&&q[1]===y))assert.deepEqual(held(p),before)
  }
})

