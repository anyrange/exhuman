import test from 'node:test'
import assert from 'node:assert/strict'
import {hex,hsl,irisName,irisSwatch} from '../../src/automation/eye-names.ts'

test('hex and hsl read sRGB triples',()=>{
  assert.equal(hex([1,0.5,0]),'#ff8000')
  assert.equal(hex([-1,2,0]),'#00ff00')
  const {hue,saturation,lightness}=hsl([0.5,0.25,0])
  assert.equal(Math.round(hue),30)
  assert.equal(lightness,0.25)
  assert.equal(saturation,1)
})

test('iris colours get everyday names',()=>{
  assert.equal(irisName([0.2,0.14,0.08]),'dark brown')
  assert.equal(irisName([0.38,0.27,0.16]),'brown')
  assert.equal(irisName([0.4,0.26,0.06]),'amber')
  assert.equal(irisName([0.3,0.34,0.37]),'grey-blue')
  assert.equal(irisName([0.38,0.41,0.43]),'light grey-blue')
  assert.equal(irisName([0.2,0.35,0.6]),'blue')
  assert.equal(irisName([0.27,0.3,0.28]),'grey-green')
  assert.equal(irisName([0.3,0.45,0.2]),'green')
  assert.equal(irisName([0.42,0.4,0.25]),'hazel')
  assert.equal(irisName([0.4,0.4,0.4]),'light grey')
})

test('a radial iris is named by its outer colour and its centre',()=>{
  const brown=[0.45,0.33,0.17],greyGreen=[0.3,0.34,0.3],greyBlue=[0.3,0.35,0.38]
  assert.equal(irisSwatch(brown,greyGreen,0.9,'Radial').name,'hazel')
  assert.equal(irisSwatch(brown,greyBlue,0.8,'Radial').name,'grey-blue with a brown centre')
  assert.deepEqual(irisSwatch(greyGreen,brown,0.8,'Radial'),{name:'brown',color:hex(brown),centre:hex(greyGreen)})
})

test('a structural iris mixes both colours by its blend',()=>{
  const dark=[0.2,0.14,0.08],light=[0.4,0.29,0.16]
  assert.equal(irisSwatch(dark,light,1,'Structural').name,'dark brown')
  assert.equal(irisSwatch(dark,light,0,'Structural').color,hex(light))
  assert.equal(irisSwatch(dark,light,0.5,'Structural').centre,null)
})
