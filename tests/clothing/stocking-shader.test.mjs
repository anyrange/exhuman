import test from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'
import {sampleStockingFolds} from '../../src/clothing/shader-folds.js'
import {tearGLSL} from '../../src/clothing/shader-tears.js'

test('fold sampling uses each side of the four bend regions and releases on lift',()=>{
  // Use a synthetic signed slope in each row. No private maps are needed.
  const rows=Uint8Array.from({length:32},(_,i)=>i%4===0?128+16*Math.floor(i/4)-56:128)
  const map={data:rows,offset:(_u,v)=>4*Math.floor(v*8)}
  const s={wrinkleMap:map,wrinkleStrength:9,tensionNormalBoost:1.5}
  const out={}
  const bends=[[110,40],[480,50],[740,75],[30,145]]
  const slopes=[]
  for(const [height,z] of bends)for(const side of [-1,1]){
    const point=[10,side*height,z]
    sampleStockingFolds(out,s,...point,.4,0,0,0)
    assert.equal(out.y,0)
    slopes.push(out.x)
    sampleStockingFolds(out,s,...point,.4,0,0,.02)
    assert.ok(out.x===0&&out.y===0)
  }
  assert.ok(slopes[0]<0&&slopes.at(-1)>0)
  assert.ok(slopes.every((value,i)=>!i||value>slopes[i-1]))
  sampleStockingFolds(out,s,10,280,15,.4,0,0,0)
  assert.ok(out.x===0&&out.y===0)
  sampleStockingFolds(out,{...s,wrinkleMap:null},10,110,40,.4,0,0,0)
  assert.ok(out.x===0&&out.y===0)
})

if(process.env.CLOTH_WEBGL==='1')test('a pulling preview stays on its own leg and leaves the intact yarn between openings',async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true})
  try{
    const page=await browser.newPage()
    const result=await page.evaluate(source=>{
      const canvas=document.createElement('canvas')
      canvas.width=canvas.height=128
      const gl=canvas.getContext('webgl2',{antialias:false,premultipliedAlpha:false})
      const program=gl.createProgram()
      function compile(type,text){
        const shader=gl.createShader(type)
        gl.shaderSource(shader,text)
        gl.compileShader(shader)
        if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader))
        gl.attachShader(program,shader)
      }
      compile(gl.VERTEX_SHADER,`#version 300 es
        void main(){gl_Position=vec4(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.,0.,1.);}`)
      compile(gl.FRAGMENT_SHADER,`#version 300 es
        precision highp float;
        #define CLOTH_TEAR 1
        #define saturate(x) clamp(x,0.,1.)
        uniform vec3 vTearSupport;
        out vec4 color;
        ${source}
        void main(){
          vec2 p=(gl_FragCoord.xy/128.-.5)*.08;
          color=stockingDamage(vec3(.12*vTearSupport.z+p.x,.45+p.y,0.));
        }`)
      gl.linkProgram(program)
      if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program))
      gl.useProgram(program)
      const loc=name=>gl.getUniformLocation(program,name)
      gl.uniform2f(loc('g_tearRange'),0,1)
      gl.uniform1i(loc('g_tearAtlas'),0)
      gl.uniform1i(loc('g_tearTable'),1)
      function bind(target,unit){
        gl.activeTexture(unit)
        gl.bindTexture(target,gl.createTexture())
        gl.texParameteri(target,gl.TEXTURE_MIN_FILTER,gl.NEAREST)
        gl.texParameteri(target,gl.TEXTURE_MAG_FILTER,gl.NEAREST)
      }
      bind(gl.TEXTURE_2D_ARRAY,gl.TEXTURE0)
      const pixels=new Uint8Array(4*4*4)
      for(let i=0;i<16;i++)if(i%4===0||i%4===3)pixels[i*4]=255
      gl.texImage3D(gl.TEXTURE_2D_ARRAY,0,gl.RGBA8,4,4,1,0,gl.RGBA,gl.UNSIGNED_BYTE,pixels)
      bind(gl.TEXTURE_2D,gl.TEXTURE1)
      const table=new Float32Array([.12,.45,0,.03,12.5,0,0,.5,0,12.5,0,.5,0,0,1,1])
      function draw(progress,side=1,support=1){
        gl.uniform3f(loc('vTearSupport'),0,support,side)
        table[15]=progress
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA32F,4,1,0,gl.RGBA,gl.FLOAT,table)
        gl.drawArrays(gl.TRIANGLES,0,3)
        const bytes=new Uint8Array(4*128*128)
        gl.readPixels(0,0,128,128,gl.RGBA,gl.UNSIGNED_BYTE,bytes)
        if(gl.getError())throw Error('Failed to sample the fabric damage buffer')
        let openings=0,thinning=0
        for(let i=0;i<bytes.length;i+=4){openings+=bytes[i]/255;thinning+=bytes[i+1]}
        return {openings,thinning}
      }
      return {open:draw(1),other:draw(1,-1),off:draw(1,1,0),early:draw(-.25),late:draw(-.9)}
    },tearGLSL)
    assert.equal(result.open.openings,128*64)
    for(const key of ['other','off','early','late'])assert.equal(result[key].openings,0)
    assert.ok(result.early.thinning>0&&result.late.thinning>result.early.thinning)
  }finally{await browser.close()}
})
