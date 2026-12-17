import {allExpressionPresets,faces} from '../../head/catalog.js'

// The artist may have posed just one eye or used a raw rig channel. Do
// not bake that pose into the neutral identity.
export function neutralEyes({expression,rawExpression}){
  const values=typeof expression==='string'?allExpressionPresets[expression]?.values:expression
  return !faces.some(([id,,, ...ops])=>values?.[id]&&ops.some(op=>
    (Array.isArray(op)?op[0]:op).startsWith('eye')))&&
    !Object.entries(rawExpression??{}).some(([key,v])=>v&&/^(CTRL_expressions\.)?eye/.test(key))
}

// Fraction down the opening, in a frame aligned to the two outer corners.
// Only accept a pair of open, well-resolved, approximately front-facing eyes.
// A single portrait cannot reliably separate a large gaze change from anatomy.
export function irisFractions({points:p,photo}){
  if(!photo||!p)return
  const ids=[33,133,159,145,263,362,386,374,468,469,471,473,474,476]
  if(ids.some(i=>!p[i]?.confidence||!Number.isFinite(p[i].x+p[i].y)))return
  const dx=p[263].x-p[33].x,dy=p[263].y-p[33].y
  const span=Math.hypot(dx,dy)
  if(!(span*photo.height>=95))return
  const x=i=>(dx*p[i].x+dy*p[i].y)/span
  const y=i=>Math.sign(dx)*(dx*p[i].y-dy*p[i].x)/span
  const values=[],widths=[]
  for(const [a,b,t,l,c] of [[33,133,159,145,468],[362,263,386,374,473]]){
    const width=x(b)-x(a),gap=y(t)-y(l),diameter=Math.abs(x(c+1)-x(c+3))
    const center=(x(c)-x(a))/width,fraction=(y(t)-y(c))/gap
    if(width*photo.height<30||gap*photo.height<8||gap<.18*width||gap>.6*width||
      diameter<.24*width||diameter>.65*width||center<.34||center>.66||
      fraction<.30||fraction>.66)return
    widths.push(width)
    values.push(fraction)
  }
  if(Math.min(...widths)<.72*Math.max(...widths)||Math.abs(values[0]-values[1])>.09)return
  return values
}

// Equal travel preserves existing left/right differences. Test the predicted
// correction and bracket it, keeping the smallest error on the rendered pair.
export async function refineIris(target,before,param,probe){
  const error=v=>v.map((x,i)=>Math.abs(x-target[i]))
  const initial=error(before)
  const delta=before.map((v,i)=>v-target[i])
  if(delta[0]*delta[1]<=0||Math.max(...initial)<.018)return
  const guess=(delta[0]+delta[1])*.5*800 // ~10 mm opening, 1.25 mm travel
  let score=initial[0]+initial[1],best
  // Reserve the outer 20 units for artists. A second solve cannot push
  // the same pair further and further toward a hard stop.
  const lo=Math.max(-80,Math.min(0,param.lo+20)),hi=Math.min(80,Math.max(0,param.hi-20))
  const tried=new Set([0])
  for(const scale of [1,1.5,.5]){
    const d=Math.max(lo,Math.min(hi,Math.round(guess*scale)))
    if(tried.has(d))continue
    tried.add(d)
    const after=await probe(d)
    if(!after)continue
    const e=error(after)
    if(e.some((v,i)=>v>=initial[i])||e[0]+e[1]>=score-.005)continue
    score=e[0]+e[1]
    best={delta:d,target,before,after}
    if(Math.max(...e)<.01)break
  }
  return best
}
