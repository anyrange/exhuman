// Catalog-only nylon for the synthetic block. New hollow courses follow
// three fitting pins. The matting underneath open stitches is the studio
// backdrop, never geometry taken from a character.
import * as T from 'three'

// Height relative to knee, half width, fore-aft radius, axis adjustment.
const courses=[
  [-368,28,34,0],[-303,29,35,-2],[-260,32,39,-4],[-205,38,46,-8],
  [-151,46,55,-11],[-99,51,61,-11],[-50,49,58,-5],[-20,46,55,0],
  [1,48,56,3],[28,49,60,3],[73,54,65,3],[141,59,72,5],
  [216,66,81,7],[272,73,88,9],[322,78,96,7],[389,79,94,3]
]
function nylon(ref){
  const heavy=ref===1,mesh=ref===3
  const m=new T.MeshPhysicalMaterial({
    color:heavy?0x1c191c:0x231e21,roughness:.8,specularIntensity:.13,
    sheen:.19,sheenColor:0x82747b,sheenRoughness:.72,
    transparent:true,opacity:1,depthWrite:false
  })
  m.defines.USE_UV=''
  m.customProgramCacheKey=()=> 'stocking-'+ref
  m.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>',`
      #include <color_fragment>
      vec2 knit = vUv;
      float grazing = 1. - abs(dot(normalize(vNormal),normalize(vViewPosition)));
      float knee = exp(-pow(abs(knit.y-.45)/.072,2.));
      float stretch = smoothstep(.44,.69,knit.y);
      float hem = (1. - smoothstep(.08,.25,knit.y)) + smoothstep(.59,.75,knit.y);
      float density = clamp(${heavy?'.965':ref===4?'.914':'.867'}+.22*grazing+.05*hem-.043*stretch-.027*knee, .65, .997);
      diffuseColor.rgb *= (1.+.32*stretch+.14*knee)*(1.-.35*grazing);
      ${mesh?`
      vec2 loopUV = vec2(knit.x*27.,knit.y*53.);
      vec2 delta = abs(fract(vec2(loopUV.x+loopUV.y,loopUV.x-loopUV.y)+.5)-.5);
      vec2 aa = clamp(fwidth(loopUV),.016,.46);
      float thread=1.-smoothstep(.026,.087+.66*(aa.x+aa.y),min(delta.x,delta.y));
      density=mix(.34+.42*grazing,.995,thread);
      diffuseColor.rgb*=mix(.84,.46,thread);
      `:''}
      ${ref===2?`
      // Deliberately interrupted runs, with a few remaining cross strands.
      float damage=0.,run=0.;
      vec2 pulled=knit+.0013*vec2(sin(knit.y*703.),sin(knit.x*251.));
      ${[[.017,.646,.07,.017,.27],[.064,.549,.088,.021,.48],[-.021,.473,.104,.031,-.14],[.027,.266,.044,.009,-.8],
         [1.951,.649,.078,.015,-.39],[2.028,.595,.076,.022,-.55],[1.992,.349,.064,.014,.65],[2.052,.224,.084,.012,.17]].map(([u,y,w,h,a])=>
         `{
            vec2 local=(pulled-vec2(${u},${y}))/vec2(${w},${h});
            local.y+=local.x*(${a}+.15*local.x);
            float edge=length(local)+.08*sin(local.x*10.+local.y*4.);
            damage=max(damage,1.-smoothstep(.76,1.,edge));
            run=max(run,exp(-abs(local.y)*.9)*(1.-smoothstep(.3,.9,abs(local.x))));
         }`).join('\n')}
      float ladder=sin(knit.y*1060.+knit.x*5.+2.*cos(knit.y*244.));
      float yarn=sin(knit.x*710.+knit.y*6.);
      density*=1.-damage*(.34-.17*ladder)-.16*run*(.65+.35*yarn);
      `:''}
      diffuseColor.a *= density;
    `)
  }
  return m
}

export function hosiery(frame,body,ref){
  const p=[],uv=[],faces=[],segments=64
  const sections=new T.CatmullRomCurve3(courses.map(([,x,z,d])=>new T.Vector3(x,z,d)),false,'catmullrom',.42)
  for(const side of [-1,1]){
    const joint=name=>new T.Vector3().fromArray(frame.joints,3*body.jointNames.indexOf(name+(side>0?'_l':'_r')))
    const ankle=joint('foot'),knee=joint('calf'),thigh=joint('thigh')
    for(let row=0;row<=128;row++){
      const q=row/128,t=q*(courses.length-1),j=Math.min(Math.floor(t),courses.length-2)
      const y=.001*T.MathUtils.lerp(courses[j][0],courses[j+1][0],t-j)
      const mid=knee.clone().lerp(y<0?ankle:thigh,y/((y<0?ankle:thigh).y-knee.y))
      const shape=sections.getPoint(q)
      for(let i=0;i<=segments;i++){
        const u=i/segments-.5,a=2*Math.PI*u,s=Math.sin(a),c=Math.cos(a),index=p.length/3
        const pad=Math.exp(-((y/.038)**2))*(4*Math.max(c,0)**5+2*s*s)
        const tuck=1.15*Math.cos(620*y+4*s*side)*Math.exp(-(((y+.007)/.026)**2))*Math.max(-c,0)
        p.push(mid.x+.001*s*(shape.x+pad),mid.y,mid.z+.001*(shape.z+c*(shape.y+pad+tuck)))
        uv.push(u+side+1,mid.y)
        if(i&&row){
          const k=index-segments-2
          faces.push(k,k+1,index,k,index,index-1)
        }
      }
    }
  }
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(p,3))
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
  g.setIndex(faces);g.addGroup(0,faces.length,0);g.computeVertexNormals()
  const mesh=new T.Mesh(g,[nylon(ref)])
  mesh.receiveShadow=true
  return mesh
}
