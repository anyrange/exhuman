import test from 'node:test'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import * as T from 'three'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {sampleBust,isolateHair} from '../../src/hair-studio/key.js'
import {createService} from '../../services/hair-studio.mjs'

test('separated locks survive keying across transformed meshes and green hair works on magenta',()=>{
  const group=new T.Group()
  for(const [x,color] of [[0,0xff00ff],[2,0x14dd20],[-2,0x14dd20]]){
    const mesh=new T.Mesh(new T.BoxGeometry(),new T.MeshBasicMaterial({color}))
    mesh.position.x=x;group.add(mesh)
  }
  const samples=sampleBust(group),result=isolateHair(samples,'magenta')
  assert.equal(result.ratio,1/3)
  assert.ok(result.positions.every((x,i)=>i%3!==0||Math.abs(x)>1))
  assert.ok(result.indices.every(i=>i<result.positions.length/3))
  assert.equal(result.error,'')
})

test('mixed vertex color triangle is clipped, empty and missing key fail closed',()=>{
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute([0,0,0,1,0,0,0,1,0],3))
  geo.setAttribute('color',new T.Float32BufferAttribute([0,1,0,1,1,1,1,1,1],3))
  const object=new T.Mesh(geo,new T.MeshBasicMaterial({vertexColors:true}))
  const result=isolateHair(sampleBust(object),'lime')
  assert.ok(result.ratio>0&&result.ratio<1&&!result.error)
  object.material.vertexColors=false
  assert.match(isolateHair(sampleBust(object),'lime').error,/No clear/)
  object.material.color.set(0x00ff00)
  assert.match(isolateHair(sampleBust(object),'lime').error,/No usable/)
})

test('matched cameras use the approved front and each Tripo image has a distinct named slot',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'hair-camera-'))
  const image='data:image/jpeg;base64,YQ=='
  let uploads=0,jobs=0
  try{
    const service=createService({TRIPO_API_KEY:'fixture',GEMINI_API_KEY:'fixture'},dir,async(url,opts)=>{
      if(url.includes('googleapis')){
        const {parts}=JSON.parse(opts.body).contents[0]
        assert.equal(parts[0].inlineData.data,'YQ==')
        assert.equal(parts[1].inlineData.mimeType,'image/png')
        assert.match(parts[2].text,/Straight rear/)
        return Response.json({candidates:[{content:{parts:[{inlineData:{mimeType:'image/jpeg',data:'Yg=='}}]}}]})
      }
      if(url.endsWith('/files')){
        uploads++;return Response.json({data:{file_token:await opts.body.get('file').text()}})
      }
      jobs++
      assert.ok(url.endsWith('/v3/generation/multiview-to-model'))
      const body=JSON.parse(opts.body)
      assert.equal(body.texture,true);assert.equal(body.model,'P2-20260801')
      assert.deepEqual(body.inputs,[{front:'a'},{back:'b'},{left:'c'}])
      return Response.json({data:{task_id:'fixture-task'}})
    })
    const back=await service.submit('concept',{key:'lime',prompt:'waves',reference:image,view:'back',variant:0,requestId:crypto.randomUUID()})
    const payload={key:'lime',image,extra:{back:back.image,wearerLeft:'data:image/jpeg;base64,Yw=='},sideSlot:'left',requestId:crypto.randomUUID()}
    await service.submit('shape',payload);await service.submit('shape',payload)
    await assert.rejects(service.submit('shape',{...payload,extra:{back:image},requestId:crypto.randomUUID()}),/different/)
    assert.equal(uploads,3);assert.equal(jobs,1)
  }finally{await rm(dir,{recursive:true,force:true})}
})
