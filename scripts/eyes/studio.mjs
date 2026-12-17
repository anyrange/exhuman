import {chromium} from 'playwright-core'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'

const dir='output/playwright/eyes/studio'
mkdirSync(dir,{recursive:true})
const b=await chromium.launch({channel:'chrome'})
try{
  const page=await b.newPage({viewport:{width:1640,height:900}})
  const issues=[]
  page.on('pageerror',e=>issues.push(e.message))
  page.on('console',m=>{if(m.type()==='error')issues.push(m.text())})
  await page.goto((process.env.HUMANOIT_URL||'http://127.0.0.1:5848')+'/editor.html?preset=asian&tab=Eyes&tool=Iris&focus=eyes&qa')
  await page.waitForFunction(()=>!!window.forma)
  const labels=['Limbal ring','Veins','Vessel reach','Iris depth','Wetness']

  await page.screenshot({path:dir+'/editor.png'})
  for(const [id,angle] of [['front',0],['rotate',-42],['alternate',32],['dry',0]]){
    const png=await page.evaluate(({angle,id})=>{
      const {stage,model,s}=window.forma
      const {figure,orbit,camera,renderer}=stage
      const eye=figure.group.getObjectByName('Left eye')
      const target=eye.geometry.boundingSphere.center.clone()
      eye.localToWorld(target)
      const other=figure.group.getObjectByName('Right eye')
      target.lerp(other.localToWorld(other.geometry.boundingSphere.center.clone()),.5)
      const look={...s.look,lightAngle:angle}
      if(id==='dry')Object.assign(look,{eyeWetness:0,eyeVeins:0,eyeRing:0})
      stage.update(model,look)
      orbit.target.copy(target)
      camera.position.copy(target)
      camera.position.z+=.196
      orbit.update()
      stage.render()
      return renderer.domElement.toDataURL()
    },{angle,id})
    writeFileSync(dir+'/'+id+'.png',Buffer.from(png.split(',')[1],'base64'))
  }
  for(const label of labels){
    if(label==='Veins')await page.getByRole('button',{name:'Optics',exact:true}).click()
    const slider=page.getByRole('slider',{name:label,exact:true})
    const start=Number(await slider.inputValue())
    await slider.press('ArrowRight')
    assert.equal(Number(await slider.inputValue()),start+1)
    await slider.press('ArrowLeft')
  }
  await page.locator('.eye-toggle').click()
  await page.waitForFunction(()=>window.forma.stage.figure.geometry.attributes.position.array!==window.forma.model.positions)
  await page.getByRole('button',{name:'Export',exact:true}).click()
  const [download]=await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button',{name:/Rigged model/}).click()
  ])
  const binary=readFileSync(await download.path())
  const doc=JSON.parse(binary.toString('utf8',20,20+binary.readUInt32LE(12)))
  for(const name of ['Left eye','Right eye']){
    const node=doc.nodes.find(n=>n.name===name)
    const material=doc.materials[doc.meshes[node.mesh].primitives[0].material]
    const texture=doc.textures[material.pbrMetallicRoughness.baseColorTexture.index]
    const image=doc.images[texture.source]
    assert.ok(doc.bufferViews[image.bufferView].byteLength>20000)
    assert.equal(material.alphaMode??'OPAQUE','OPAQUE')
  }
  assert.equal(await page.evaluate(()=>window.forma.eyes.mode),'idle')
  await page.locator('.eye-toggle').click()
  assert.ok(await page.evaluate(()=>window.forma.stage.figure.geometry.attributes.position.array===window.forma.model.positions))
  assert.deepEqual(issues,[])
  console.log('Eye controls, light rotation and GLB check passed')
}finally{await b.close()}
