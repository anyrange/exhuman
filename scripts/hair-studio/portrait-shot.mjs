// Mount the real downloaded hair back on the animated, detached character.
// No replacement character or reference photography enters the game pack.
import {readFileSync} from 'node:fs'
import {unzipSync,strFromU8} from 'fflate'
import {readPortrait} from '../../src/hair-studio/locks/portrait-player.js'
import {portraitPrograms} from '../../src/hair-studio/locks/portrait-programs.js'
import assert from 'node:assert/strict'

export async function attachComparison(page,filename){
  const entries=unzipSync(readFileSync(filename))
  const manifest=JSON.parse(strFromU8(entries['manifest.json']))
  assert(!manifest.motion.sample&&manifest.motion.loop&&manifest.motion.name==='Standard')
  readPortrait(entries['portrait.bin'],manifest)
  // Only execute a module that is an exact copy of the local reference code.
  const source=readFileSync('src/hair-studio/locks/portrait-player.js','utf8')
  const expected=source+'\nexport const loadPortrait=createPortraitLoader('+JSON.stringify(portraitPrograms)+')\n'
  assert.equal(strFromU8(entries['portrait-player.js'])===expected,true,'Re-export from this build before capture.')
  const origin=new URL(page.url()).origin
  for(const key of ['portrait.bin','portrait.glb','near.glb'])
    await page.route(origin+'/comparison/'+key,route=>route.fulfill({body:Buffer.from(entries[key]),contentType:'application/octet-stream'}))
  const three=(await (await page.request.get(origin+'/src/hair-studio/locks/portrait-player.js')).text())
    .match(/import \* as T from ['"]([^'"]+)['"]/)[1]
  assert(three.startsWith('/'))
  await page.route(origin+'/comparison/player.js',route=>route.fulfill({contentType:'text/javascript',
    body:expected.replace("from 'three'","from '"+three+"'")}))
  const modes=(process.env.GAME_MODES||'near,portrait,console').split(',')
  assert(modes.every(name=>['editor','near','portrait','console'].includes(name)))
  if(modes.length===4)assert.deepEqual(modes,['editor','console','portrait','near'])
  await page.evaluate(async({manifest,modes,three})=>{
    const {loadPortrait}=await import('/comparison/player.js')
    const {GLTFLoader}=await import('/node_modules/three/examples/jsm/loaders/GLTFLoader.js')
    const read=async key=>(await fetch('/comparison/'+key)).arrayBuffer()
    const f=forma,stage=f.stage,st=stage.figure.studio
    const {AnimationMixer,Group,Vector3}=await import(three)
    const loader=new GLTFLoader()
    const holder=new Group()
    holder.position.fromArray(manifest.originInPortrait)
    st.root.parent.add(holder)
    const clips=await loadPortrait(new Uint8Array(await read('portrait.bin')),manifest)
    const native=clips.create()
    const attached={console:native}
    for(const name of ['portrait','near']){
      if(!modes.includes(name))continue
      const model=await loader.parseAsync(await read(name+'.glb'),'')
      const root=model.scene,mixer=new AnimationMixer(root)
      mixer.clipAction(model.animations[0]).play()
      root.traverse(o=>{if(o.isMesh)o.frustumCulled=false})
      attached[name]={root,setTime:time=>mixer.setTime(time)}
    }
    for(const {root} of Object.values(attached)){
      root.visible=false
      holder.add(root)
    }
    const labels={near:'Mobile  /  Near',portrait:'Portable  /  GLB',console:'Console  /  Baked',editor:'Editor  /  Hybrid'}
    // Measure framing on the head socket. Both halves of each comparison
    // follow these same camera coordinates, independent of hair quality.
    const center=(y,z)=>{
      const p=holder.localToWorld(new Vector3(0,y,z)).project(stage.camera)
      return [Math.round((1+p.x)*480),Math.round((1-p.y)*512)]
    }
    if(modes.length===4)window.shotCenters=[]
    window.gameShot=(ctx,i,fps,w,h,background)=>{
      const t=i/fps
      if(window.shotCenters)window.shotCenters[i]=[center(.025,.035),center(-.243,.095)]
      const {sun,power}=st.hybrid.mesh.children[0].material.uniforms
      native.setLight(sun.value,power.value)
      const blur=ctx.createLinearGradient(0,0,0,78)
      blur.addColorStop(0,'#0c1119aa');blur.addColorStop(1,'#0c111900')
      modes.forEach((name,j)=>{
        const asset=attached[name]
        if(name!=='editor'){
          st.root.visible=false
          asset.root.visible=true
          asset.setTime(t)
        }else st.root.visible=true
        stage.renderer.shadowMap.needsUpdate=true
        stage.render()
        ctx.save()
        const sheet=modes.length===4
        ctx.translate(w*(sheet?j%2:j),sheet?h*Math.floor(j/2):0)
        ctx.fillStyle=background;ctx.fillRect(0,0,w,h)
        ctx.drawImage(stage.renderer.domElement,0,0,w,h)
        if(sheet){
          ctx.restore()
          if(asset)asset.root.visible=false
          st.root.visible=true
          return
        }
        ctx.fillStyle=blur;ctx.fillRect(0,0,w,78)
        ctx.font='600 20px system-ui'
        const width=ctx.measureText(labels[name]).width+62
        ctx.fillStyle='#0d1520e8'
        ctx.beginPath();ctx.roundRect(18,17,width,42,10);ctx.fill()
        ctx.fillStyle=({near:'#e0e6ef',portrait:'#eac289',console:'#92efd3',editor:'#c1c3ff'})[name]
        ctx.beginPath();ctx.arc(40,38,5,0,2*Math.PI);ctx.fill()
        ctx.fillStyle='#f4f6fb'
        ctx.fillText(labels[name],56,45)
        ctx.restore()
        if(asset)asset.root.visible=false
        st.root.visible=true
      })
    }
    window.stopGameShot=()=>{
      holder.removeFromParent()
      native.dispose();clips.dispose()
      st.root.visible=true
    }
  },{manifest,three,modes})
}
