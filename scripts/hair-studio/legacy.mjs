// Keep testing older projects without surfacing the procedural cuts in the library.
export async function legacyCut(page,name){
  await page.waitForFunction(()=>window.forma?.stage)
  await page.evaluate(async name=>{
    const {settings,cuts}=await import('/src/hair-studio/curves.js')
    const key=Object.keys(cuts).find(k=>cuts[k]===name)
    if(!key)throw Error('Unknown legacy cut '+name)
    const f=window.forma
    f.edit(s=>Object.assign(s.look,{hair:'studio',showHair:true,groom:settings(key),...(key==='cascade'?{hairColor:'#131210'}:{})}),'commit',{panel:true})
    f.focus('head',false)
  },name)
}
