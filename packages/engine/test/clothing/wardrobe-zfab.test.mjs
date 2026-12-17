import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,readdirSync} from 'node:fs'
import {zipSync} from 'fflate'
import {readZfab,applyZfab,physicalPreview} from '../../src/clothing/wardrobe-zfab.js'
import {addGarment,createWardrobe,normalizeWardrobe,packWardrobe,setFabric} from '../../src/clothing/wardrobe.js'

// A minimal independent test swatch. The preview contains a false ZIP marker.
const u32=n=>{const b=Buffer.alloc(4);b.writeUInt32LE(n);return b}
const f32=n=>{const b=Buffer.alloc(4);b.writeFloatLE(n);return b}
function map(input){
  const keys=Object.keys(input)
  return Buffer.concat([Buffer.from([keys.length,...keys.map(k=>k.length),...keys.map(k=>input[k][0])]),
    ...keys.map(k=>u32(input[k][1].length)),...keys.flatMap(k=>[Buffer.from(k),input[k][1]])])
}
function fabric(){
  const values={fSuK:100000,fSvK:10000,fBuK:500,fBvK:3500,fDensity:.00018,fFriction:.04,fThickness:.5,fHK:10000}
  const point=map({fLengthRatio:[6,f32(1.25)],fStiffnessRatio:[6,f32(3)]})
  const nonlinear=Buffer.concat([u32(1),Buffer.from([22]),u32(point.length),point])
  const physics=map({...Object.fromEntries(Object.entries(values).map(([k,v])=>[k,[6,f32(v)]])),listNonlinearSuK:[20,nonlinear]})
  const file=map({qsFabricNameUTF8:[15,Buffer.from('Swatch test')],mapPhysical:[22,physics]})
  return Buffer.concat([Buffer.from('PREVIEWPK\x03\x04'),zipSync({'sample.fab':file,'other.png':Buffer.from('ignored')})])
}

test('reads little-endian scalar and curve data through a prefixed ZIP directory',()=>{
  const result=readZfab(fabric())
  assert.equal(result.name,'Swatch test')
  assert.deepEqual(result.values.listNonlinearSuK,[[1.25,3]])
  assert.equal(result.values.fDensity,Math.fround(.00018))
  assert.deepEqual(physicalPreview(result),{weight:180,weft:75,warp:52,bend:25,shear:35,friction:4})
})

test('import affects selected physical controls and keeps the shader, clearance, raw values and per-panel edits',()=>{
  const w=createWardrobe(),dress=addGarment(w,'dress')
  const original=structuredClone(dress.regions.front)
  applyZfab(dress,'back',fabric())
  assert.deepEqual(dress.regions.front,original)
  assert.equal(dress.regions.whole.zfab,undefined)
  assert.equal(dress.regions.back.physical.weight,180)
  assert.deepEqual(dress.regions.back.material,original.material)
  assert.equal(dress.regions.back.physical.thickness,original.physical.thickness)
  assert.deepEqual(normalizeWardrobe(packWardrobe(w)),w)
  applyZfab(dress,'whole',fabric())
  assert.equal(dress.regions.front.zfab.values.fBvK,3500)
  setFabric(dress,'back','denim')
  assert.equal(dress.regions.back.zfab,undefined)
  assert.deepEqual(normalizeWardrobe(packWardrobe(w)),w)
  assert.throws(()=>applyZfab(dress,'front',new Uint8Array(20)),/fabric/)
  assert.equal(dress.regions.front.zfab.name,'Swatch test')
})

const library=process.env.ZFAB_LIBRARY
test('user-supplied fabric records round-trip with non-linear curves intact',{skip:!library},()=>{
  const files=readdirSync(library,{recursive:true}).filter(name=>name.endsWith('.zfab'))
  assert.ok(files.length>0)
  for(const file of files){
    const w=createWardrobe(),item=addGarment(w,'skirt')
    const bytes=readFileSync(library+'/'+file)
    const source=readZfab(bytes)
    applyZfab(item,'whole',bytes)
    const loaded=normalizeWardrobe(JSON.parse(JSON.stringify(packWardrobe(w))))
    assert.deepEqual(loaded.items[0].regions.front.zfab,source,file)
    assert.deepEqual(loaded,w,file)
  }
})
