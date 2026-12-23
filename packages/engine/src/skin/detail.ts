import {Color, Vector4} from 'three'
import {ageAmount, ageOf} from '../head/age.ts'
import {readSkin} from './parameters.ts'
import type {IUniform} from 'three'
import type {SkinControl, SkinGroup, SkinSettings} from '../types/skin.ts'
import type {Look} from '../types/state.ts'

// exhuman: skin detail beyond the 66 original controls: a natural undertone, tone variation, close-up
// pores, single marks and age. A look without any of it never compiles this shader code (the
// SKIN_DETAIL define), so it draws the same pixels as before.
export const detailGroups: SkinGroup[] = [
  {
    name: 'Natural skin',
    controls: (
      [
        [
          'skinUndertone',
          'Natural undertone',
          'Melanin covers the blush: brown lids and ears and a broad, neutral sheen on deep skin, grey-white eyes.',
        ],
        [
          'skinVariation',
          'Tone variation',
          'Uneven tone over the face, as in a photo. Spreads the freckles of Freckle density over the whole face.',
        ],
        [
          'skinPores',
          'Close-up pores',
          'Pores, and in portraits the net of furrows between them, that break up the shine.',
        ],
      ] as const
    ).map(([id, label, tip]) => ({id, label, tip, default: 0, min: 0, max: 100, step: 1, unit: '%'})),
  },
]
export const detailControls: SkinControl[] = detailGroups.flatMap(g => g.controls)

/** One mole or beauty mark: millimetres on the resting face (x to the character's left, y up from eye level). */
export interface SkinMark {
  x: number
  y: number
  size: number
  depth: number
}
export const maxMarks = 16
/** The look without any of this, for the plain Studio material. */
export const detailOff = {
  ...Object.fromEntries(detailControls.map(c => [c.id, 0])),
  skinMarks: undefined,
  photoSkin: undefined,
  age: undefined,
}

const finite = (v: unknown, min: number, max: number, fallback: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : fallback
export function marksOf(look: Look): SkinMark[] {
  if (!Array.isArray(look.skinMarks)) return []
  return look.skinMarks.slice(0, maxMarks).map((m: Partial<SkinMark>) => ({
    x: finite(m?.x, -80, 80, 0),
    y: finite(m?.y, -180, 90, 0),
    size: finite(m?.size, 0.3, 12, 2),
    depth: finite(m?.depth, 0, 100, 60),
  }))
}
const level = (look: Look, id: string) => finite(look[id], 0, 100, 0) * 0.01
export const hasDetail = (look: Look): boolean =>
  detailControls.some(c => level(look, c.id) > 0) || marksOf(look).length > 0 || ageAmount(ageOf(look.age).years) > 0

// What age adds to the original controls at full strength, on top of the person's own values.
const aged: [part: 'lines' | 'texture' | 'tone', id: string, amount: number][] = [
  ['texture', 'skinDry', 22],
  ['texture', 'skinTexture', 25],
  ['texture', 'skinPoreScale', 28],
  ['texture', 'skinNormal', 22],
  ['texture', 'skinRoughness', 9],
  ['texture', 'skinCavity', 12],
  ['tone', 'skinMottle', 24],
  ['tone', 'skinSpots', 9],
  ['tone', 'skinSun', 10],
  ['tone', 'skinEye', 5],
]
/** The skin settings with the age on top. The stored values stay the person's own. */
export function agedSkin(look: Look, s: SkinSettings, limits: SkinControl[]): SkinSettings {
  const age = ageOf(look.age),
    amount = ageAmount(age.years)
  if (!amount) return s
  const out = {...s}
  for (const [part, id, add] of aged) {
    const max = limits.find(c => c.id === id)?.max ?? 100
    out[id] = Math.min(Math.max(max, s[id] ?? 0), (s[id] ?? 0) + add * amount * age[part] * 0.01)
  }
  return out
}

/** How the finish shows on skin with this much melanin (0–1), and the freckles beyond the few everybody has. */
export function sheenOf(s: SkinSettings, melanin: number) {
  const {skinGloss = 45, skinSweat = 0, skinOil = 28, skinFreckles = 8, skinFreckleDark = 52} = s
  // The shine of dry skin is broad. Gloss above the usual and sweat narrow it back to a wet glint.
  const dry = Math.max(0, Math.min(1, 1 - (skinGloss - 45) / 23)) * (1 - 0.01 * skinSweat)
  return {
    broad: melanin * dry,
    // Follows the finish: a matte one takes the added shine away as well.
    oil: 0.42 * melanin * Math.min(1, skinOil / 28),
    freckles: Math.max(0, Math.min(1, (skinFreckles - 8) / 92)),
    freckleDepth: skinFreckleDark / 52,
  }
}

export interface DetailUniforms {
  [name: string]: IUniform
  skinTrue: IUniform<Vector4>
  skinAge: IUniform<Vector4>
  skinSheen: IUniform<Vector4>
  skinBare: IUniform<Color>
  skinMarks: IUniform<Vector4[]>
}
export function detailUniforms(): {uniforms: DetailUniforms; update(look: Look): void} {
  const uniforms: DetailUniforms = {
    skinTrue: {value: new Vector4()},
    skinAge: {value: new Vector4()},
    skinSheen: {value: new Vector4()},
    skinBare: {value: new Color()},
    skinMarks: {value: Array.from({length: maxMarks}, () => new Vector4())},
  }
  return {
    uniforms,
    update(look) {
      const {r, g, b} = uniforms.skinBare.value.set(look.skin)
      const light = 0.2126 * r + 0.7152 * g + 0.0722 * b
      // How much melanin covers the blood: nothing on fair skin, nearly all on deep skin.
      const cover = Math.max(0, Math.min(1, (0.5 - light) / 0.4))
      const undertone = level(look, 'skinUndertone')
      uniforms.skinTrue.value.set(
        undertone * (0.25 + 0.75 * cover),
        undertone * cover,
        level(look, 'skinVariation'),
        level(look, 'skinPores'),
      )
      const sheen = sheenOf(readSkin(look), undertone * cover)
      uniforms.skinSheen.value.set(sheen.broad, sheen.oil, sheen.freckles, sheen.freckleDepth)
      const age = ageOf(look.age),
        amount = ageAmount(age.years)
      uniforms.skinAge.value.set(
        amount * age.lines * 0.01,
        amount * age.texture * 0.01,
        amount * age.tone * 0.01,
        undertone,
      )
      const marks = marksOf(look)
      uniforms.skinMarks.value.forEach((v, i) => {
        const m = marks[i]
        if (m) v.set(m.x, m.y, m.size / 2, m.depth * 0.01)
        else v.set(0, 0, 0, 0)
      })
    },
  }
}

// Everything is drawn on the undeformed template (millimetres, y from 1.6 m), so it follows identity,
// expression and pose, and the texture baker records it in the exported maps.
export const detailGLSL = `
#ifdef SKIN_DETAIL
uniform vec3 skinBare;
uniform vec4 skinTrue,skinAge,skinSheen,skinMarks[${maxMarks}];
float detailFold=0.;
float dHash(vec2 p){
  uvec2 v=uvec2(ivec2(floor(p*16.+.5))+ivec2(65536));
  v=v*1664525u+1013904223u;v.x+=v.y*1664525u;v.y+=v.x*1664525u;v^=v>>16u;v.x+=v.y*1664525u;
  return float((v.x^(v.x>>16u))&65535u)/65535.;
}
float dNoise(vec2 p){
  vec2 i=floor(p),f=fract(p);f=f*f*f*(f*(f*6.-15.)+10.);
  return mix(mix(dHash(i),dHash(i+vec2(1.,0.)),f.x),mix(dHash(i+vec2(0.,1.)),dHash(i+1.),f.x),f.y);
}
// The face unrolled round a cylinder, so that spots stay round where it turns to the side.
vec2 wrapFace(vec3 p){return vec2(atan(p.x,p.z-.012)*82.,(p.y-1.6)*1000.);}
// Round soft spots, one at most per cell of the grid. chance: how many cells hold one.
float dSpots(vec2 p,float chance,float seed){
  vec2 c=floor(p);float best=0.;
  for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++){
    vec2 k=c+vec2(float(i),float(j));
    if(dHash(k+seed)>chance)continue;
    vec2 d=p-k-.2-.6*vec2(dHash(k+seed+11.),dHash(k+seed+23.));
    d.y*=.8+.5*dHash(k+seed+5.);
    float r=mix(.12,.36,pow(dHash(k+seed+37.),2.));
    float edge=length(d)*(1.+.3*(dNoise(p*5.+k)-.5));
    best=max(best,(1.-smoothstep(r*.55,r*1.3,edge))*(.4+.6*dHash(k+seed+3.)));
  }
  return best;
}
// A crease: a sharp core in a soft trough, with a slight swelling beside it.
float crease(float d,float w){
  float g=d/w,t=d/(2.6*w),s=(abs(d)-3.6*w)/(2.*w);
  return .62*exp(-g*g)+.38*exp(-t*t)-.2*exp(-s*s);
}
// Age lines and folds. x: fine creases, y: the edges of the folds head/age.ts raises in the shape.
vec2 ageCreases(vec3 p){
  vec2 q=vec2(p.x,p.y-1.6)*1000.;
  float x=abs(q.x),side=q.x<0.?17.:3.,z=p.z*1000.;
  float front=smoothstep(45.,75.,z);
  float a=skinAge.x,fine=0.,broad=0.;
  // Forehead: long shallow lines that follow the brow and break up along their length.
  if(q.y>30.&&q.y<82.){
    float arch=3.*exp(-pow((x-30.)/18.,2.));
    for(int i=0;i<6;i++){
      float n=float(i);
      float y=38.+n*7.3+arch*(1.-.12*n)+4.2*(dNoise(vec2(q.x*.032+n*9.7,n*3.1))-.5)+1.1*(dNoise(vec2(q.x*.11,n*5.))-.5);
      float reach=1.-smoothstep(16.+18.*dHash(vec2(n,side)),34.+18.*dHash(vec2(n+4.,side)),x);
      float part=smoothstep(.25,.75,dNoise(vec2(q.x*.055+n*4.3,n*7.+1.)));
      float weight=.35+.65*dHash(vec2(n*3.,8.));
      float late=clamp(a*2.2-.18*abs(n-1.5),0.,1.);
      fine+=.72*crease(q.y-y,.55+.4*part)*reach*(.08+.92*part)*weight*late;
    }
  }
  // Between the brows: two uneven upright furrows.
  if(x<15.&&q.y>2.&&q.y<42.){
    float c=(q.x<0.?6.1:4.9)+.10*(q.y-20.)+1.3*(dNoise(vec2(q.y*.08,side))-.5);
    float len=smoothstep(6.,18.,q.y)*(1.-smoothstep(q.x<0.?21.:26.,q.x<0.?33.:38.,q.y));
    fine+=(q.x<0.?.45:.68)*crease(x-c,.85)*len*clamp(1.6*a-.2,0.,1.);
  }
  // Crow's feet fan out from the outer corner of the eye, mostly level and downwards.
  vec2 e=vec2(x-45.5,q.y-4.5);
  float r=length(e);
  if(e.x>0.&&r<26.){
    float ang=atan(e.y,e.x);
    for(int i=0;i<5;i++){
      float n=float(i);
      float dir=.52-.33*n+.2*(dHash(vec2(n,side))-.5)-.007*r*(n-1.);
      float reach=smoothstep(3.,8.,r)*(1.-smoothstep(7.+7.*dHash(vec2(n,side+2.)),14.+9.*dHash(vec2(n,side+2.)),r));
      fine+=.5*(.45+.55*dHash(vec2(n,side+6.)))*crease(r*sin(ang-dir)+.8*(dNoise(vec2(r*.22,n*5.+side))-.5),.42+.014*r)*reach;
    }
  }
  // Under the eye: the lower edge of the bag and finer lines inside it.
  if(x>12.&&x<54.&&q.y<4.&&q.y>-24.){
    float u=(x-31.)/16.;
    float bag=-10.4+5.2*u*u+1.2*u;
    float ends=smoothstep(13.,22.,x)*(1.-smoothstep(38.,50.,x));
    broad+=.45*crease(q.y-bag-.5*(dNoise(vec2(q.x*.12,side))-.5),1.2)*ends;
    for(int i=0;i<3;i++){
      float n=float(i);
      float y=bag+2.7+2.1*n+1.2*(dNoise(vec2(q.x*.13+n*3.,side+n))-.5);
      float part=smoothstep(.3,.7,dNoise(vec2(q.x*.16+n*7.,side+n*2.)));
      fine+=.36*crease(q.y-y,.4)*smoothstep(17.,25.,x)*(1.-smoothstep(41.,49.,x))*(.2+.8*part);
    }
  }
  // From the wing of the nose round the corner of the mouth, then down beside the chin.
  if(q.y<-24.&&q.y>-98.&&x>12.&&x<46.){
    float t=clamp((-28.-q.y)/40.,0.,1.);
    float c=19.5+15.*sin(1.45*t)*(.86+.14*t)+.8*(dNoise(vec2(q.y*.07,side))-.5);
    float ends=smoothstep(-26.,-36.,q.y)*smoothstep(-73.,-56.,q.y);
    broad+=.85*crease((x-c)*.84,1.15)*ends;
    float d=x-30.+.11*(q.y+70.);
    broad+=.45*crease(d,1.1)*smoothstep(-68.,-76.,q.y)*smoothstep(-94.,-80.,q.y)*clamp(1.6*a-.6,0.,1.);
  }
  // Fine upright lines above the upper lip, late.
  if(x<24.&&q.y>-57.&&q.y<-42.){
    float n=q.x*.42+.5*dNoise(vec2(q.x*.2,q.y*.1)),cell=floor(n);
    float line=crease((fract(n)-.5)*2.4,.32)*dHash(vec2(cell,31.));
    fine+=.42*line*smoothstep(-42.,-51.,q.y)*smoothstep(3.,9.,x)*(1.-smoothstep(16.,23.,x))*clamp(1.8*a-1.1,0.,1.);
  }
  // Rings around the neck.
  float neck=0.;
  if(q.y<-112.&&q.y>-172.){
    for(int i=0;i<3;i++){
      float n=float(i);
      float y=-124.-14.*n+.0022*q.x*q.x+3.4*(dNoise(vec2(q.x*.04,n*6.))-.5);
      neck+=crease(q.y-y,.9)*(1.-smoothstep(18.+8.*n,44.,x))*(.2+.8*dNoise(vec2(q.x*.07,n*9.)));
    }
    neck*=smoothstep(-8.,14.,z)*.6;
  }
  return vec2(fine*front+neck,broad*front)*a;
}
// Returns the height it adds, and changes colour, roughness and oil.
float skinDetail(vec3 p,float zone,float face,vec4 fine,vec3 bare,inout vec3 color,inout float rough,inout float oil){
  vec2 q=vec2(p.x,p.y-1.6)*1000.;
  float x=abs(q.x),height=0.;
  float front=smoothstep(.045,.08,p.z)*face;
  float cheek=front*exp(-pow((x-43.)/24.,2.)-pow((q.y+18.)/20.,2.));
  float nose=front*exp(-pow((x-3.)/17.,2.)-pow((q.y+31.)/13.,2.));
  // The painted blush multiplies every tone alike. Take it back where melanin covers it.
  float blush=.73*cheek+.42*nose;
  color/=mix(vec3(1.),vec3(1.068,.787,.844),blush*skinTrue.x*.85);
  color*=exp(-vec3(.12,-.34,-.23)*(.32*vFeatures.z)*skinTrue.x);
  // The painted lids are redder than lids in a photo. Keep their shade, take most of the hue from the skin.
  if(skinAge.w>0.){
    float lids=front*exp(-pow((x-31.)/22.,4.)-pow((q.y-4.)/13.,4.));
    vec3 weights=vec3(.2126,.7152,.0722);
    vec3 calm=bare*dot(color,weights)/max(.001,dot(bare,weights));
    color=mix(color,calm,.62*lids*skinAge.w);
  }
  // Cheeks carry the blood; chin, neck and body are yellower than the face above them.
  color*=exp(vec3(.03-.12*skinTrue.y,-.05,-.18)*smoothstep(-30.,-90.,q.y)*zone*skinAge.w);
  // Zones: a deeper, cooler forehead edge, temples and jaw; warm, lighter centre of the face.
  if(skinTrue.z>0.){
    float centre=front*exp(-pow(x/26.,2.)-pow((q.y+20.)/42.,2.));
    float rim=face*max(smoothstep(52.,78.,q.y),smoothstep(34.,66.,x)*.8);
    float jaw=face*smoothstep(-58.,-96.,q.y);
    float eye=front*exp(-pow((x-30.)/19.,2.)-pow((q.y-3.)/12.,2.));
    float blotch=dNoise(q*.075+p.z*40.)+.6*dNoise(q*.19+7.)+.35*dNoise(q*.47+p.z*200.)-.98;
    float speck=fine.a-.5+.8*(dNoise(q*1.9)-.5);
    vec3 shift=-vec3(.13,.17,.17)*rim-vec3(.10,.10,.05)*jaw-vec3(.12,.16,.12)*eye+vec3(.05,.07,.07)*centre
      +blotch*vec3(.10,.15,.17)+speck*vec3(.05,.06,.07);
    // Sparse fine blemishes keep it from looking airbrushed.
    shift-=vec3(.22,.36,.42)*dSpots(wrapFace(p)*.16,.07,13.)*.32*face;
    float mid=dNoise(q*.62+p.z*300.)+.7*dNoise(q*1.15+p.z*500.)-.85;
    shift+=mid*vec3(.09,.14,.16);
    color*=exp(shift*skinTrue.z*zone);
    // Freckles lie over the whole face in many sizes, thickest over the nose and the upper cheeks.
    if(skinSheen.z>0.){
      float where=face*.22*(1.-.75*eye)*(1.-.6*jaw);
      where=clamp(where+.75*cheek+.45*nose+.35*front*exp(-pow(x/12.,2.)-pow((q.y+14.)/16.,2.)),0.,1.);
      vec2 s=wrapFace(p);
      float cloud=.55+.9*dNoise(s*.085+31.);
      float dense=skinSheen.z*where*cloud;
      s+=.7*(vec2(dNoise(s*.7),dNoise(s*.7+37.))-.5);
      float dots=.62*dSpots(s*.62,.95*dense,71.)+.6*dSpots(s*.4+9.,.6*dense,113.)+.5*dSpots(s*.23+3.,.22*dense,151.);
      color*=exp(-dots*skinSheen.w*zone*vec3(.33,.62,.80));
    }
    rough=clamp(rough+skinTrue.z*zone*.09*blotch,.22,.94);
  }
  // Melanin-rich skin shows a broad neutral sheen.
  oil=clamp(oil+skinSheen.y*zone*(.4+fine.g),0.,.9);
  // Pores as small pits that widen towards the nose, on a jittered grid in the surface.
  if(skinTrue.w>0.){
    float where=clamp(.42*face+.85*cheek+1.1*nose+.5*front*smoothstep(26.,40.,q.y),0.,1.)*zone;
    float px=max(length(dFdx(p)),length(dFdy(p)))*1000.;
    float seen=1.-smoothstep(.22,.62,px);
    if(where>0.&&seen>0.){
      vec2 s=wrapFace(p)*mix(1.28,1.02,nose);
      vec2 cell=floor(s);float pit=0.;
      for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++){
        vec2 c=cell+vec2(float(i),float(j));
        vec2 at=c+vec2(dHash(c+3.),dHash(c+19.))*.8+.1;
        float size=mix(.13,.27,dHash(c+41.));
        vec2 d=(s-at)*vec2(1.12,1.-.18*dHash(c+7.));
        pit=max(pit,exp(-dot(d,d)/(size*size))*(.45+.55*dHash(c+11.)));
      }
      float furrow=abs(dNoise(s*1.05+dNoise(s*.5)*2.)-.5);
      furrow=1.-smoothstep(0.,.09,furrow);
      float amount=skinTrue.w*where*seen;
      height-=amount*(1.5*pit+.42*furrow);
      color*=exp(-amount*pit*vec3(.16,.24,.27));
      rough=clamp(rough+amount*(.13*pit-.03),.2,.94);
      oil=clamp(oil-amount*.5*pit,0.,.9);
    }
  }
  // The net of furrows between the pores is coarse enough for a portrait, where single pores are not.
  if(skinTrue.w>0.){
    float px=max(length(dFdx(p)),length(dFdy(p)))*1000.;
    float seen=1.-smoothstep(.45,1.1,px);
    if(seen>0.){
      vec2 s=wrapFace(p);
      // Two layers turned against each other and bent, so that no row of the noise grid shows.
      s+=2.6*(vec2(dNoise(s*.23+5.),dNoise(s*.23+47.))-.5)+.9*(vec2(dNoise(s*.7+61.),dNoise(s*.7+83.))-.5);
      vec2 a=mat2(.80,.60,-.60,.80)*s*.68,b=mat2(.39,-.92,.92,.39)*s*.84+17.;
      float grain=smoothstep(0.,.2,abs(dNoise(a)-.5))+smoothstep(0.,.2,abs(dNoise(b)-.5))-1.35;
      float where=(.25+.45*face+.5*cheek+.4*nose+.3*front*smoothstep(26.,40.,q.y))*zone;
      float amount=skinTrue.w*where*seen;
      height+=(.5+.35*skinTrue.y)*amount*grain;
      color*=1.+.05*amount*grain;
      oil=clamp(oil*(1.+.8*amount*grain),0.,.9);
    }
  }
  if(skinAge.x>0.){
    vec2 lines=ageCreases(p)*zone;
    height-=3.4*lines.x+5.*lines.y;
    detailFold=clamp(max(abs(lines.x),abs(lines.y)*1.4)*2.2,0.,1.);
    vec2 dark=max(lines,vec2(0.));
    color*=exp(-(.30*dark.x+.24*dark.y)*vec3(.62,.95,1.02));
    rough=clamp(rough+.10*dark.x+.06*dark.y,.2,.94);
    oil=clamp(oil-.3*dark.x,0.,.9);
  }
  // Age spots, thinner colour and shadow under the eyes.
  if(skinAge.z>0.){
    float where=face*(.35+.65*smoothstep(26.,52.,x)+.4*smoothstep(36.,60.,q.y));
    vec2 s=wrapFace(p);
    float late=clamp(1.6*skinAge.z-.65,0.,1.6);
    float spots=.20*dSpots(s*.07,.10*late,3.)+.24*dSpots(s*.15,.06*late,57.);
    color*=exp(-where*zone*spots*vec3(.62,1.02,1.26));
    float under=front*exp(-pow((x-29.)/15.,2.)-pow((q.y+4.)/7.,2.));
    color*=exp(-under*skinAge.z*vec3(.07,.10,.13));
    float l=dot(color,vec3(.2126,.7152,.0722));
    color=mix(color,vec3(l)*vec3(1.10,.985,.86),.10*skinAge.z*zone);
  }
  // The picture already shows the freckles, folds and pores of this skin. Only added marks lie over it.
  #ifdef SKIN_PHOTO
  color=mix(color,photoColor,photoHeld);
  #endif
  for(int i=0;i<${maxMarks};i++){
    vec4 m=skinMarks[i];
    if(m.w<=0.||p.z<.02)continue;
    vec2 d=q-m.xy;float r=length(d);
    if(r>m.z*2.2)continue;
    float edge=m.z*(1.+.32*(dNoise(d*2.3/m.z+float(i)*7.)-.5));
    float dot0=1.-smoothstep(edge*.62,edge*1.22,r);
    color*=exp(-dot0*m.w*(.78+.3*dNoise(d*4./m.z))*vec3(1.5,2.0,2.15));
    height+=dot0*min(1.6,m.z)*1.1*m.w;
    detailFold=max(detailFold,.4*dot0);
  }
  return height;
}
// The paint under every tone is red, most of all on lids and ears. Melanin covers that: they keep their
// shade and take the hue of the skin, the lids a little deeper than the face. Lips and nails are left out.
void detailLids(vec3 p,float zone,vec3 bare,inout vec3 color){
  float x=abs(p.x)*1000.,y=(p.y-1.6)*1000.,z=p.z*1000.;
  float lids=smoothstep(60.,85.,z)*exp(-pow((x-32.)/21.,4.)-pow((y-7.)/14.,4.));
  float ears=smoothstep(60.,68.,x)*(1.-smoothstep(45.,56.,z))*smoothstep(-60.,-45.,y);
  vec3 weights=vec3(.2126,.7152,.0722);
  vec3 calm=bare*dot(color,weights)/max(.001,dot(bare,weights));
  #ifdef SKIN_PHOTO
  zone*=1.-photoHeld;
  #endif
  color=mix(color,calm*vec3(.95,1.,1.07),max(.9*max(lids,ears),.45*smoothstep(-75.,-50.,y))*skinTrue.y*zone);
  color*=1.-.16*lids*skinTrue.y*zone;
}
// Lips on deep skin: melanin takes most of the red, above all in the upper lip.
void detailLips(vec3 p,inout vec3 color){
  float light=dot(color,vec3(.2126,.7152,.0722));
  color=mix(color,light*vec3(1.36,.925,.80),lipBorder(p)*.6*skinTrue.y*(1.-.8*cosmetics.x));
}
#endif
`
