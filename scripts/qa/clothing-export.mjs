import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'

// Isolated browser profile. Exercise the actual editor and reopen the GLB
// without writing to the user's library or persisting a test character.
const b=await chromium.launch({channel:'chrome',headless:true})
try{
  const p=await b.newPage({viewport:{width:1440,height:900}})
  const failures=[]
  p.on('console',m=>{if(m.type()==='error')failures.push(m.text())})
  p.on('pageerror',e=>failures.push(e.message))
  await p.goto('http://127.0.0.1:'+(process.env.PORT||5848)+'/?qa=1&preset=asian&pose=asianFitted&tab=Style&tool=Clothing')
  await p.waitForFunction(()=>document.documentElement.dataset.ready==='true')
  const result=await p.evaluate(async()=>{
    const {glb,obj}=await import('/src/studio/rig-export.js')
    const {createWardrobe,addGarment}=await import('/src/clothing/wardrobe.js')
    const {stage}=forma
    const canvas=document.createElement('canvas')
    canvas.width=canvas.height=8
    const c=canvas.getContext('2d')
    c.fillStyle='#62788d';c.fillRect(0,0,8,8)
    const image=canvas.toDataURL()
    forma.edit(s=>{
      Object.assign(s.look,{clothing:true,skirt:false,stockings:0})
      const w=s.wardrobe=createWardrobe()
      addGarment(w,'stocking')
      addGarment(w,'ribbon')
      const item=addGarment(w,'skirt')
      Object.assign(item.regions.front.material,{opacity:.68,stripedHem:true,colorMap:image,normalMap:image,opacityMap:image,roughnessMap:image})
      addGarment(w,'shirt').visible=false
      w.selected=item.id
    },'commit',{panel:true})
    await new Promise(resolve=>setTimeout(resolve,500))
    return forma.task('Testing export…',async()=>{
      const instances=forma.clothing.instances()
      const skirt=instances.find(r=>r.item.type==='skirt')
      // Each physical triangle now renders as four triangles. Freeze the
      // actual displayed positions, including collision-adjusted midpoints.
      const display=skirt.instance.group.children.find(o=>o.isMesh).geometry
      const positions=display.attributes.position.array.slice()
      const physical=skirt.instance.cloth.positions.slice()
      const particles=physical.length/3
      const bytes=await glb(stage,'Sample',512)
      const doc=JSON.parse(new TextDecoder().decode(bytes.slice(20,20+new DataView(bytes.buffer).getUint32(12,true))))
      const garments=doc.nodes.filter(n=>n.extras?.ultrahumanGarment)
      const types=garments.map(n=>n.extras.ultrahumanGarment.type)
      const outfit=doc.meshes[garments.find(n=>n.extras.ultrahumanGarment.type==='skirt').mesh]
      const front=doc.materials[outfit.primitives[0].material]
      const body=doc.meshes[doc.nodes.find(x=>x.name==='Fitted body').mesh]
      const count=doc.accessors[body.primitives[0].attributes.POSITION].count
      const expected=stage.model.refinement.uvLayout().weld.length
      const objText=await obj(stage,'Sample')
      const reloaded=await stage.figure.wardrobe.readLocalGLB(bytes)
      let error=0,tested=0
      let exported
      reloaded.traverse(o=>{
        if(o.userData.ultrahumanGarment?.id===skirt.item.id)exported=o
      })
      if(!exported)throw Error('Missing exported skirt node')
      exported.traverse(o=>{
        if(!o.isMesh)return
        if(!o.isSkinnedMesh||o.geometry.attributes.position.count!==positions.length/3)
          throw Error('The exported skirt lost its skin or display vertices')
        const q=stage.camera.position.clone(),v=q.clone()
        for(let i=0;i<o.geometry.attributes.position.count;i++){
          o.getVertexPosition(i,q).applyMatrix4(o.matrixWorld)
          v.fromArray(positions,3*i)
          error=Math.max(error,v.distanceTo(q));tested++
          // This single loose layer retains every original particle as a prefix.
          if(i<particles)error=Math.max(error,v.fromArray(physical,3*i).distanceTo(q))
        }
      })
      const stocking=doc.meshes[garments.find(n=>n.extras.ultrahumanGarment.type==='stocking').mesh]
      const knit=stocking.primitives.map(({attributes,material})=>{
        const m=doc.materials[material],pbr=m.pbrMetallicRoughness
        const standard=['POSITION','NORMAL','TANGENT','TEXCOORD_0','JOINTS_0','WEIGHTS_0']
        const maps=[pbr.baseColorTexture,pbr.metallicRoughnessTexture,m.normalTexture]
        return {portable:standard.every(k=>attributes[k]!=null)&&Object.keys(attributes).length===standard.length&&
          maps.every(tex=>doc.textures[tex?.index]?.source!=null)&&(pbr.baseColorFactor?.[3]??1)===1,alpha:m.alphaMode}
      })
      return {bytes:bytes.length,count,expected,types,knit,preset:forma.s.preset,pose:forma.s.pose,
        weights:garments.map(n=>doc.skins[n.skin].joints.length),
        panels:outfit.primitives.length,front,particles,vertices:positions.length/3,
        visible:instances.every(r=>objText.includes('o '+r.item.name)),error,tested}
    })
  })
  assert.deepEqual(failures,[])
  assert.equal(result.preset,'asian')
  assert.equal(result.pose,'asianFitted')
  assert.ok(result.knit.every(p=>p.portable))
  assert.ok(result.knit.some(p=>p.alpha==='BLEND'))
  assert.equal(result.expected,result.count)
  assert.deepEqual([...new Set(result.types)].sort(),['ribbon','skirt','stocking'])
  assert.ok(result.weights.every(n=>n===342))
  assert.ok(result.tested>0&&result.error<1e-5)
  assert.equal(result.panels,2)
  assert.ok(result.vertices>result.particles)
  assert.equal(result.tested,result.vertices*result.panels)
  assert.ok(result.visible)
  assert.ok(result.front.pbrMetallicRoughness.baseColorTexture)
  assert.ok(result.front.pbrMetallicRoughness.metallicRoughnessTexture)
  assert.ok(result.front.normalTexture)
  assert.equal(result.front.alphaMode,'BLEND')
  console.log(JSON.stringify(result))
}finally{await b.close()}
