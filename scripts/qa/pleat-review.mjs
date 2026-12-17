// Render the actual Metal samples from pleat-motion.mjs. Keep both sets
// in world space so movement relative to the pinned waist remains visible.
import {chromium} from 'playwright-core'
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {rig} from './shape.mjs'
import {calculate,project} from '../../src/app/models.js'
import {applyPetiteFit} from '../../src/survey/petite-fit.js'
import {meshPattern} from '../../src/clothing/pattern.js'
import {addGarmentPreset} from '../../src/clothing/atelier.js'
import {execFileSync} from 'node:child_process'
const root='output/qa/skirt-physics'
const records=await Promise.all(['plain','pressed'].map(async id=>JSON.parse(await readFile(root+'/'+id+'.json'))))
const body=await rig(),s=applyPetiteFit(project('asian')),frame=calculate(body,s)
const item=addGarmentPreset(s,'pleats'),p=meshPattern(item.pattern,{body,frame,item})
const {indices,uv,rest2d,creases,grain,groups,pleats}=p
const browser=await chromium.launch({channel:'chrome'})
try{
  const page=await browser.newPage()
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  await page.route('**/pleat-review.html',r=>r.fulfill({contentType:'text/html',body:'<link rel="icon" href="data:,">'}))
  await page.goto('http://127.0.0.1:'+(process.env.PORT||5848)+'/pleat-review.html')
  await page.evaluate(async({item,pattern,records})=>{
    const T=await import('/node_modules/three/build/three.module.js')
    const {displayMesh}=await import('/src/clothing/loose-surface.js')
    const {createGarmentMaterial}=await import('/src/clothing/shader.js')
    const {normals}=await import('/src/math/mesh.js')
    const renderer=new T.WebGLRenderer({antialias:true})
    renderer.setSize(1440,550)
    renderer.setClearColor(0x202632)
    const scene=new T.Scene(),cam=new T.OrthographicCamera(-.94,.94,.359,-.359,.01,10)
    cam.position.set(0,1.06,3)
    cam.lookAt(0,.92,0)
    const key=new T.DirectionalLight(0xffeee0,2.6),rim=new T.DirectionalLight(0x96d4ff,2)
    key.position.set(-3,3,3);rim.position.set(2,1,-1)
    scene.add(key,rim,new T.HemisphereLight(0xfffaff,0xffebe2,1.24))
    const shots=records.map(({samples},side)=>{
      const frames=samples.map(raw=>new Float32Array(Uint8Array.from(atob(raw),c=>c.charCodeAt(0)).buffer))
      const n=frames[0].length/3
      const cloth={positions:frames[0].slice(),indices:pattern.indices,thickness:.0015}
      for(const k of ['strain','damage','contact'])cloth[k]=new Float32Array(n)
      const d=displayMesh(cloth,pattern),geo=new T.BufferGeometry()
      geo.setIndex(new T.BufferAttribute(d.indices,1))
      geo.setAttribute('uv',new T.BufferAttribute(d.uv,2))
      geo.setAttribute('pleatGrain',new T.BufferAttribute(d.grain,3))
      for(const [k,a] of Object.entries(d.attrs))geo.setAttribute(k,new T.BufferAttribute(a,k==='normal'||k==='position'?3:1))
      const mesh=new T.Mesh(geo,createGarmentMaterial(item.regions.front.material,{pleated:true}))
      mesh.position.x=side ? .47 : -.47
      mesh.frustumCulled=false
      scene.add(mesh)
      return i=>{
        cloth.positions.set(frames[i])
        d.sync()
        normals(d.attrs.position,d.indices,d.attrs.normal)
        geo.attributes.position.needsUpdate=geo.attributes.normal.needsUpdate=true
      }
    })
    const canvas=document.createElement('canvas')
    canvas.width=1440;canvas.height=550
    const c=canvas.getContext('2d')
    window.renderFrame=i=>{
      shots.forEach(f=>f(i))
      renderer.render(scene,cam)
      c.drawImage(renderer.domElement,0,0)
      c.fillStyle='#404754';c.fillRect(720,30,1,490)
      c.textAlign='center';c.fillStyle='#f6f5f3';c.font='600 24px system-ui'
      c.fillText('Before',360,56);c.fillText('Pressed and stitched',1080,56)
      c.font='18px system-ui';c.fillStyle='#c5ccd9'
      c.fillText((i<8?'At rest':i<28?'Side-to-side motion':'Recovery')+'    /    '+(i/10).toFixed(1)+' s',720,518)
      return canvas.toDataURL('image/png').split(',')[1]
    }
  },{item,records,pattern:{indices:[...indices],uv:[...uv],rest2d:[...rest2d],grain:[...grain],creases,pleats,groups}})
  await mkdir(root+'/frames',{recursive:true})
  for(let i=0;i<50;i++){
    const result=await page.evaluate(i=>window.renderFrame(i),i)
    if(errors.length)throw Error(errors.join('\n').slice(0,1200))
    await writeFile(root+'/frames/'+i+'.png',Buffer.from(result,'base64'))
  }
}finally{await browser.close()}
execFileSync('ffmpeg',['-loglevel','error','-y','-framerate','10','-i',root+'/frames/%d.png','-c:v','libx264','-pix_fmt','yuv420p','-crf','15','-movflags','+faststart',root+'/pleats.mp4'])
