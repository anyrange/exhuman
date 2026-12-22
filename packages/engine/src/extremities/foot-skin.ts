import type {Vector2, Vector4} from 'three'
import type {DetailSides} from '../types/hands.ts'
import {toes as digitIds} from './controls.ts'
import {ankleNormalGLSL, fineContourGLSL} from './dorsal-contours.ts'
import {lateralGLSL} from './lateral-relief.ts'
import {footVeinGLSL} from './foot-veins.ts'
// Supply side-specific values without adding another vertex attribute.
export function updateFootFinish(
  target: Vector4,
  detail: DetailSides | null | undefined,
  toes: Vector2 | null | undefined,
  joints: Vector2[] | null | undefined,
): Vector4 {
  const amount = (value: unknown, min = 0) =>
    Number.isFinite(value) ? Math.max(min, Math.min(1, (value as number) * 0.01)) : 0
  toes?.set(amount(detail?.left?.toeMatte), amount(detail?.right?.toeMatte))
  if (joints)
    for (const [i, id] of digitIds.entries()) {
      const key = id + 'JointRelief'
      joints[i].set(amount(detail?.left?.[key]), amount(detail?.right?.[key]))
    }
  return target.set(
    amount(detail?.left?.matte),
    amount(detail?.left?.rose, -1),
    amount(detail?.right?.matte),
    amount(detail?.right?.rose, -1),
  )
}

// Coordinates stay on the welded skin through contact deformation and UV
// expansion. These vectors are zero on old projects and outside the feet.
export const footSkinGLSL = `
uniform vec4 footFinish;
uniform vec2 toeMatte;
uniform vec2 toeJoints[5];
varying vec4 vFootField,vFootVein;
varying vec4 vFootStyle;
varying vec4 vFootRelief;
float footGauss(float x){return exp(-x*x);}
${ankleNormalGLSL}
${fineContourGLSL}
${lateralGLSL}
${footVeinGLSL}
// The same millimetre chart is used by the instep and the vessel paths.
// Its dimensionless slope feeds both the live normal and UV baking passes.
vec3 footSlope(vec2 gradient,float side){
  return vec3(side*gradient.x,-.47*gradient.y,gradient.y);
}
// Each toe has a short dorsal depression, a rounded shoulder and a pair
// of shallow creases. Evaluate the slopes in the rest skin so they follow
// the hinges. No horizontal color stroke or baked direction of lighting.
vec2 jointSlope(vec3 q,float pixel,float textureNoise,float compression,float side){
  if(q.z<125.||q.y<9.||q.y>33.||pixel>=2.)return vec2(0.);
  vec2 gain;
  vec3 center;
  float scale,skew;
  if(q.x<154.){
    gain=toeJoints[0];center=vec3(137.,23.,182.);scale=1.33;skew=.24;
  }else if(q.x<175.){
    gain=toeJoints[1];center=vec3(166.6,17.,183.);scale=1.;skew=.10;
  }else if(q.x<189.){
    gain=toeJoints[2];center=vec3(182.5,16.9,171.);scale=.84;skew=.32;
  }else if(q.x<201.){
    gain=toeJoints[3];center=vec3(194.7,16.,156.);scale=.72;skew=.41;
  }else{
    gain=toeJoints[4];center=vec3(205.6,15.4,138.);scale=.60;skew=.18;
  }
  float strength=side>0.?gain.x:gain.y;
  if(strength<=0.)return vec2(0.);
  vec3 d=(q-center)/scale;
  float mask=smoothstep(-4.,0.,d.y)*(1.-smoothstep(5.,7.,abs(d.x)))
    *(1.-smoothstep(8.,11.,abs(d.z)));
  if(mask<=0.)return vec2(0.);
  // Two flanking transitions around the joint. The narrower transverse
  // creases use their own curved axes and fade first at a distance.
  vec2 t=d.xz;
  vec2 joint=-dorsalSection(t,vec2(.14,-2.1),vec2(3.3,5.35),vec2(.13,0.)).yz
    +.48*dorsalSection(t,vec2(3.4,-3.2),vec2(2.45,5.8),vec2(.2,0.)).yz
    -.42*dorsalSection(t,vec2(-2.4,-2.5),vec2(2.85,5.88),vec2(.14,0.)).yz;
  vec2 u=t.yx+vec2(.14*textureNoise,0.);
  vec2 crease=-.36*dorsalSection(u,vec2(.44,-.5),vec2(.94,5.07),vec2(-skew,.038)).zy
    -.14*dorsalSection(u,vec2(-1.81,1.),vec2(.79,3.9),vec2(.17-skew,.018)).zy;
  float footprint=pixel/scale;
  float folds=(.87+.34*clamp(compression,0.,1.))*(1.-smoothstep(.39,1.36,footprint));
  return strength*mask*((1.-smoothstep(1.15,2.,footprint))*joint+folds*crease);
}
void footSkin(inout SkinSample s,vec3 p,inout float specular,out float recess){
  recess=0.;
  vec3 q=1000.*vec3(abs(p.x),p.yz);
  float pixel=length(fwidth(q))*.55;
  if(p.y>.205)return;
  vec4 detail=p.x>0.?dorsalLeft:dorsalRight;
  vec4 crest=p.x>0.?crestLeft:crestRight;
  if(dot(abs(vFootField)+abs(vFootVein)+abs(vFootRelief)+detail,vec4(1.))+crest.w<.0001)return;
  float x=q.x,y=q.y,z=q.z;
  vec3 form=dorsalHeight(q,pixel,detail);
  vec4 wall=lateralProfile(q,pixel,crest.w);
  float rise=form.x+wall.x;
  s.relief.slope+=wall.yzw*vec3(sign(p.x),1.,1.);
  // Approximate the blocked solid angle from the depth below the
  // surrounding wall, using a soft 2.4 mm horizon radius. A convex
  // shoulder stays open. Apply visibility only in the lighting pass.
  float depth=max(0.,-wall.x);
  recess=1.-1./(1.+.174*depth*depth);
  s.relief.slope+=footSlope(form.yz,sign(p.x));
  // Reuse the filtered, irregular complexion already sampled on the
  // rest mesh. A periodic pigment function reads as stripes on the instep.
  float fleck=clamp(2.4*s.variation.x,-1.,1.);
  float mottling=clamp(.73*fleck+1.18*s.variation.y,-1.,1.);
  // Work relative to the existing complexion, before applying local
  // flushing and vessel contrast. Both controls taper out at the ankle.
  float luma=dot(s.pigment,vec3(.2126,.7152,.0722));
  s.pigment=max(vec3(0.),mix(vec3(luma),s.pigment,1.+.63*vFootRelief.w))*exp2(vFootRelief.z);
  float warm=clamp(vFootField.x,-1.4,1.65);
  s.pigment*=1.+max(warm,0.)*vec3(.071,-.204,-.164)+min(warm,0.)*vec3(-.02,-.145,-.097);
  // Separate pink capillary patches from the smaller pigment grain.
  // The two scales are filtered in the rest chart so neither slides
  // when the foot swings. Keep flushed regions from becoming flat red.
  float cloud=clamp(3.3*s.variation.x-1.1*s.variation.y,-1.,1.);
  float flush=.24*cloud*vFootField.y*(.38+.62*smoothstep(.0,.84,max(warm,0.)));
  s.pigment*=exp(mottling*vFootField.y*vec3(.092,.124,.133)+flush*vec3(.071,-.102,-.078));
  s.oil=clamp(s.oil+.036*flush,0.,.94);
  float plantar=1.-smoothstep(3.,18.,y);
  s.rough=clamp(s.rough+vFootField.w*(.123*plantar-.052+.073*fleck),.1,.96);
  // Slightly lower absorption on stretched, exposed skin. The height
  // field supplies the moving highlight, never a fixed white stripe.
  float exposed=smoothstep(.09,.98,rise);
  s.pigment*=exp(crest.z*exposed*vec3(.111,.159,.173));
  float stretch=crest.z*smoothstep(0.,2.6,wall.x);
  s.pigment*=exp(stretch*vec3(.155,.216,.265));
  s.rough-=.030*clamp(rise,0.,1.);
  if(vFootVein.w>.001&&pixel<5.){
    vec2 gradient;
    vec3 vessel=footVessels(q,vFootVein.xyz,sign(p.x),pixel,vFootStyle.xy,crest.xy,gradient);
    float coverage=vFootVein.w*(1.-smoothstep(2.,5.,pixel));
    vessel.xy*=coverage;
    // Absorption is broad and faint. The narrower raised surface uses
    // the skin's own finish and receives the moving studio lights.
    // Buried blood attenuates long wavelengths preferentially. Keep the
    // shallowest crests closer to the surrounding skin tone.
    vec3 extinction=mix(vec3(.153,.068,.047),vec3(.102,.078,.069),smoothstep(.38,1.18,vessel.z));
    float absorb=vessel.x*vFootStyle.w;
    s.pigment*=exp(-extinction*absorb/(1.+.31*absorb));
    float ridge=vessel.y*vFootStyle.z;
    // A 1.407 mm height scale, with a saturating response at junctions.
    float taper=1./(1.+.50*ridge);
    float relief=1.407*coverage*vFootStyle.z*taper*taper;
    s.relief.slope+=relief*footSlope(gradient,sign(p.x));
    float shallow=crest.z*smoothstep(.09,.76,ridge);
    s.pigment*=exp(shallow*vec3(.118,.169,.19));
    s.rough-=.023*shallow;
  }
  // The coarse mesh response remains active at larger distances.
  s.rough=max(.10,s.rough-.016*min(vFootRelief.x,1.));
  // A dry surface broadens the main lobe and reduces the narrow oil
  // reflection. Preserve local roughness differences from the skin tile.
  float ridge=p.x>0.?ankleGain.x:ankleGain.y;
  if(ridge>0.&&z<150.)s.height+=ridge*ankleHeight(q);
  vec2 finish=(p.x>0.?footFinish.xy:footFinish.zw)*skinMask()*(1.-smoothstep(153.,200.,y));
  s.rough=min(.96,s.rough+.145*finish.x);
  s.oil*=1.-.89*finish.x;
  // Match the metatarsal arc. Let dry tips diffuse a broad window
  // reflection without changing the skin color or the nail material.
  float toes=(p.x>0.?toeMatte.x:toeMatte.y)*smoothstep(117.,161.,z+.48*(x-150.))
    *(1.-smoothstep(40.,80.,y))*skinMask();
  s.rough=min(.96,s.rough+.13*toes);
  s.oil*=1.-.90*toes;
  specular*=1.-.78*toes;
  // Target the instep, leaving the warmer toe pads and ankle alone.
  float instep=footGauss((z-119.)/59.)*smoothstep(8.,28.,y);
  s.pigment*=exp(finish.y*instep*vec3(.126,-.091,-.055));
  if(vFootRelief.y>.001){
    // Two short, diverging creases localized to the outer ball, only
    // during flexion. Leave the long surface between the tendons clear.
    vec3 u=q-vec3(192.,22.,106.);
    float offset=u.z+.15*u.x+.28*u.y+.007*u.x*u.x+.36*fleck;
    float fold=footGauss(offset/1.3)*footGauss(u.x/13.)
      +.56*footGauss((offset-5.+.29*u.x)/.93)*footGauss((u.x-5.)/8.);
    float gain=vFootRelief.y*footGauss(u.y/13.)*(1.-smoothstep(1.,2.6,pixel));
    s.height-=4.1*gain*fold;
    s.pigment*=1.-min(.35,.22*gain*fold);
  }
  vec2 joint=jointSlope(q,pixel,fleck,vFootField.z,p.x);
  s.relief.slope+=vec3(sign(p.x)*joint.x,0.,joint.y);
  // Only compressed dorsal skin bunches into small folds. No transverse
  // stroke through the relaxed toes, even with flexion lines turned up.
  if(vFootField.z>.6&&z>122.&&pixel<1.4){
    vec2 u=q.xz-vec2(135.,181.);
    vec2 v=q.xz-vec2(180.,158.);
    float fold=footGauss(u.x/5.9)*footGauss((u.y+.13*u.x+.031*u.x*u.x+.55*fleck)/1.1)
      +.52*footGauss(v.x/3.4)*footGauss((v.y+.51*v.x+.38*fleck)/.86);
    float depth=fold*smoothstep(.60,1.54,vFootField.z)*smoothstep(12.,21.,y);
    s.height-=1.8*depth*(1.-smoothstep(.35,1.4,pixel));
  }
}
`
