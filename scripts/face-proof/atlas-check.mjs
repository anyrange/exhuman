// Run from Humanoit with node scripts/face-proof/atlas-check.mjs <PNG path> [original OBJ directory].
// The second row, when supplied, compares our embedded mesh to the matching original files.
import {readFile} from 'node:fs/promises'
import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import {skullAtlas,skullLandmarks} from '../../src/head/tissue/atlas/index.js'

const out=process.argv[2]
if(!out)throw Error('Supply a PNG destination')
const bits=skullAtlas(),models=[]
assert.equal(Object.keys(bits).length,13)
assert.ok(skullLandmarks.leftEye[0]>0 && skullLandmarks.rightEye[0]<0)
assert.ok(skullLandmarks.glabella[1]>skullLandmarks.nasion[1])
let vertices=0,triangles=0
for(const [name,{positions:p,triangles:t}] of Object.entries(bits)){
  assert.ok(p.every(Number.isFinite)&&p.length%3===0&&t.length%3===0&&t.length)
  assert.ok(t.every(i=>i<p.length/3))
  const edges=new Map()
  const keys=Array.from({length:p.length/3},(_,i)=>p.subarray(i*3,i*3+3).join(','))
  assert.equal(new Set(keys).size,keys.length,name+' repeated vertex')
  let volume=0
  for(let i=0;i<t.length;i+=3){
    const [a,b,c]=[3*t[i],3*t[i+1],3*t[i+2]]
    const dx=p[b]-p[a],dy=p[b+1]-p[a+1],dz=p[b+2]-p[a+2]
    const ex=p[c]-p[a],ey=p[c+1]-p[a+1],ez=p[c+2]-p[a+2]
    const x=dy*ez-dz*ey,y=dz*ex-dx*ez,z=dx*ey-dy*ex
    assert.ok(x*x+y*y+z*z>0,name+' zero-area triangle')
    for(const [u,v] of [[a,b],[b,c],[c,a]]){
      const key=u+'/'+v
      edges.set(key,(edges.get(key)||0)+1)
    }
    volume+=p[a]*x+p[a+1]*y+p[a+2]*z
  }
  for(const [key,count] of edges){
    assert.equal(count,1,name+' duplicate directed edge')
    assert.equal(edges.get(key.split('/').reverse().join('/')),1,name+' missing opposite edge')
  }
  assert.ok(volume>0,name+' inconsistent winding')
  vertices+=p.length/3
  triangles+=t.length/3
}
console.log(vertices,'vertices',triangles,'triangles')
const ids=['3199','3200','3265','3269','3272','3273','3287','3371','3375','3378','3379','3392','3394']
if(process.argv[3]){
  const original={}
  for(const [i,name] of Object.keys(bits).entries()){
    const positions=[],triangles=[]
    const lines=(await readFile(process.argv[3]+'/FJ'+ids[i]+'.obj','utf8')).split('\n')
    for(const line of lines){
      if(line.startsWith('v ')){
        const [,x,y,z]=line.trim().split(/\s+/).map(Number)
        positions.push(x+.655894,z-1518.077682,-y-151.998301)
      }
      if(line.startsWith('f '))for(const part of line.trim().split(/\s+/).slice(1))triangles.push(parseInt(part,10)-1)
    }
    original[name]={positions,triangles}
  }
  models.push({title:'BodyParts3D 4.0 · Source',bones:original})
}
models.push({title:'Humanoit · Compact atlas',bones:Object.fromEntries(Object.entries(bits).map(([k,v])=>
  [k,{positions:Array.from(v.positions),triangles:Array.from(v.triangles)}]))})

const browser=await chromium.launch({channel:'chrome',headless:true})
try{
  const page=await browser.newPage({viewport:{width:1290,height:1200}})
  // Serve only the installed local Three modules needed for this verification.
  await page.route('http://atlas.test/**',async route=>{
    const path=new URL(route.request().url()).pathname
    if(path==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html><meta charset=utf-8><main></main>'})
    if(!['/three.module.js','/three.core.js'].includes(path))return route.abort()
    return route.fulfill({contentType:'text/javascript',body:await readFile('node_modules/three/build'+path)})
  })
  await page.goto('http://atlas.test/')
  await page.evaluate(async models=>{
    const T=await import('/three.module.js')
    const main=document.querySelector('main')
    document.body.style='background:#141921;color:#fdf6eb;font:17px system-ui;margin:0'
    main.style='padding:20px'
    const renderer=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true})
    renderer.setSize(405,416)
    renderer.setClearColor(0x1e2630)
    const camera=new T.OrthographicCamera(-94,94,97,-97,1,1000)
    camera.position.z=400
    for(const {title,bones} of models){
      const row=document.createElement('div')
      row.style='display:flex;justify-content:space-between;margin:8px 0 16px'
      const header=document.createElement('strong')
      header.textContent=title
      main.append(header,row)
      const scene=new T.Scene(),group=new T.Group()
      scene.add(group)
      for(const [name,bone] of Object.entries(bones)){
        const geom=new T.BufferGeometry()
        geom.setAttribute('position',new T.Float32BufferAttribute(bone.positions,3))
        geom.setIndex(bone.triangles)
        geom.computeVertexNormals()
        const color=name==='frontal'?0xe7d5b8:name.endsWith('Zygoma')?0xe69870:name.endsWith('Maxilla')?0xd7abc0:
          name.endsWith('Nasal')?0x82cfc4:0x768eaa
        group.add(new T.Mesh(geom,new T.MeshStandardMaterial({color,roughness:1})))
      }
      group.position.y=-28
      const key=new T.DirectionalLight(0xfff6eb,2.55)
      key.position.set(1,1.2,1.4)
      scene.add(key,new T.HemisphereLight(0xffffff,0xc7d8ef,.96))
      for(const angle of [0,-42,76]){
        group.rotation.y=angle*Math.PI/180
        renderer.render(scene,camera)
        const img=new Image()
        img.src=renderer.domElement.toDataURL()
        await img.decode()
        row.append(img)
      }
      for(const child of group.children){child.geometry.dispose();child.material.dispose()}
    }
    main.append('BodyParts3D, © The Database Center for Life Science licensed under CC Attribution 4.0 International. Simplified and transformed.')
    const credit=document.createElement('div')
    credit.textContent='https://dbarchive.biosciencedbc.jp/en/bodyparts3d/download.html · https://creativecommons.org/licenses/by/4.0/'
    credit.style='margin-top:4px;font-size:14px;color:#b3bdcc'
    main.append(credit)
    renderer.dispose()
  },models)
  await page.locator('main').screenshot({path:out})
}finally{await browser.close()}
