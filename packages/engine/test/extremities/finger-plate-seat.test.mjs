import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DoubleSide,Mesh,Raycaster,Vector3} from 'three'
import {controlsFor} from '../../src/extremities/controls.js'
import {fingerPlate} from '../../src/extremities/finger-nail-plate.js'

// Millimetres. The synthetic pad narrows toward the tip while its dorsal
// centerline stays level, then rounds off underneath a free extension.
const tip=16,radius=6
function pad(narrowing){
  return (u,y)=>{
    const v=Math.max(0,Math.min(1,(y-8.5)/2.5))
    return -(1.8+narrowing*v*v*(3-2*v))*u*u
  }
}

function plate(t,bed,{edge=15,tilt=0,sign=1,arch=0,shoulder=0}={}){
  function surface(x,y){
    if(y>tip-.12*x*x)return -Infinity
    return bed(x/radius,y)-.12*Math.max(0,y-12)**2
  }
  const digits={fingerPlates:100,fingerPlateEdge:edge,fingerPlateTaper:34,
    fingerPlateArch:arch,thumbNailTilt:tilt,thumbNailShoulder:shoulder}
  const c=controlsFor(digits,sign===1?'left':'right','fingerPlates')
  const {geo}=fingerPlate({id:'thumb',sign},{surface,local:(x,y)=>[x,y],tip,radius},c)
  const mesh=new Mesh(geo)
  mesh.material.side=DoubleSide
  t.after(()=>{geo.dispose();mesh.material.dispose()})

  // Measure the actual closed triangles, including between radial rings.
  function slice(x,y){
    const ray=new Raycaster(new Vector3(.001*x,.001*y,.02),new Vector3(0,0,-1))
    const hits=ray.intersectObject(mesh,false)
    assert.ok(hits.length>=2,`open plate at ${x}, ${y}`)
    assert.ok(hits[0].face.normal.z>0&&hits.at(-1).face.normal.z<0,`inverted plate at ${x}, ${y}`)
    const top=1000*hits[0].point.z,bottom=1000*hits.at(-1).point.z
    const skin=surface(x,y)
    return {top,thickness:top-bottom,gap:bottom-skin,clearance:top-skin}
  }
  return {slice,position:geo.attributes.position}
}

test('the underside stays seated on both shoulders without thickening the free edge',t=>{
  for(const edge of [0,15])for(const narrowing of [.4,.8]){
    const {slice}=plate(t,pad(narrowing),{edge})
    for(const x of [-4.2,4.2])for(const y of [10,11,11.5,12]){
      const {gap,thickness}=slice(x,y)
      assert.ok(gap>-.15&&gap<.03,`underside gap ${gap} mm at ${x}, ${y}, edge ${edge}`)
      assert.ok(thickness>.45&&thickness<.85,`shoulder thickness ${thickness} mm`)
    }
    if(edge){
      const center=slice(0,21).thickness
      assert.ok(center>.5&&center<.65)
      for(const x of [-3,3])assert.ok(Math.abs(slice(x,21).thickness-center)<.025)
    }
  }
})

test('a high transverse arch clears the slope break between adjacent skin faces',t=>{
  const bed=u=>-2.4*u*u-4.5*Math.max(0,Math.abs(u)-.6)
  const {slice}=plate(t,bed,{arch:80})
  for(const x of [-.6*radius,.6*radius])for(const y of [7.2,8,8.6]){
    const {clearance}=slice(x,y)
    assert.ok(clearance>0,`skin breaks through the enamel at ${x}, ${y}`)
  }
})

test('the inner wall stays below the enamel where a rolled shoulder leaves the pad',t=>{
  for(const tilt of [-12,12]){
    const {slice}=plate(t,u=>-2.4*u*u,{arch:80,tilt,shoulder:-6})
    // The skin ends just past this line. The two faces span different
    // distances between the last supported and first unsupported samples.
    const x=-Math.sign(tilt)*.8*radius
    for(const y of [12.9,13,13.1])assert.ok(slice(x,y).thickness>.1)
  }
})

test('distal support changes the transverse arch without steering growth or absorbing roll',t=>{
  function profile({slice,position:p}){
    let end=0
    for(let i=1;i<p.count;i++)if(p.getY(i)>p.getY(end))end=i
    assert.ok(Math.abs(1000*p.getX(end))<.002)
    assert.ok(Math.abs(1000*p.getY(end)-tip-15)<.002)
    const left=slice(-3,21).top,right=slice(3,21).top,center=slice(0,21).top
    return {center,rise:center-.5*(left+right),roll:Math.atan2(right-left,6)*180/Math.PI}
  }
  const base=profile(plate(t,pad(0)))
  // Small changes in support should leave the existing enamel curve alone.
  assert.ok(Math.abs(profile(plate(t,pad(.4))).rise-base.rise)<.005)
  const narrow=profile(plate(t,pad(.8)))
  assert.ok(narrow.rise>base.rise+.1)
  for(const sign of [-1,1])for(const tilt of [-12,12]){
    const p=profile(plate(t,pad(.8),{sign,tilt}))
    assert.ok(Math.abs(p.center-base.center)<.005)
    assert.ok(Math.abs(p.rise-narrow.rise)<.005)
    assert.ok(Math.abs(p.roll-sign*tilt)<.1)
  }
})
