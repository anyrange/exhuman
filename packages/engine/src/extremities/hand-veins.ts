import {veinPath} from './foot-veins.ts'
import type {VeinKnot, VeinRoute} from '../types/hands.ts'

// The dorsal chart runs from the wrist (0) to the MCP row (75).
// Across the hand, the index and little knuckles are at −30 and +30.
// The three interdigital tributaries leave the knuckles clear. Their
// relative depth changes along the way to the radial and ulnar collectors.
// Each knot stores its chart position, radius and superficial visibility.
const wrist = [8, 0],
  fork = [7, 16],
  middle = [0.5, 36],
  radial = [-17, 23],
  outer = [15, 33]
const route = (weight: string, ...points: VeinKnot[]): VeinRoute => ({weight, points})
export const handVeinRoutes: VeinRoute[] = [
  route(
    'central',
    [[4, -46], 1.45, 0],
    [[4, -22], 1.58, 0.81],
    [wrist, 1.45, 0.66],
    [fork, 1.58, 0.85],
    [middle, 1.21, 0.7],
    [[-1, 51], 1.03, 0.52],
    [[1, 74], 0.65, 0],
  ),
  route('central', [fork, 1.14, 0.31], [outer, 1.27, 0.62], [[19, 47], 0.94, 0.34], [[20, 70], 0.64, 0]),
  route(
    'lateral',
    [[-25, -42], 1.45, 0],
    [[-24, -4], 1.34, 0.25],
    [radial, 1.13, 0.32],
    [[-21, 48], 0.95, 0.43],
    [[-19, 75], 0.62, 0],
  ),
  route('lateral', [radial, 0.91, 0.16], [[-9, 32], 1, 0.26], [middle, 0.88, 0.17]),
  route('central', [wrist, 1, 0.21], [[17, -13], 0.98, 0.29], [[19, -38], 0.72, 0]),
  route('lateral', [outer, 0.89, 0.18], [[26, 25], 1.18, 0.26], [[30, 8], 0.86, 0]),
]

// Share the continuous, pixel-filtered tube profile in footVeinGLSL.
// A fourth-power soft maximum keeps one crest at shared junctions.
function routeGLSL({points, weight}: VeinRoute) {
  return `  {
${veinPath(points, 'width', '0.')}
    path*=${weight};
    path*=path;
    field+=path.xy*path.xy;
  }`
}

// Settings are independent pigment, relief, width and layout fractions.
// Vary the whole chart so a layout change cannot detach a tributary.
// Small side-specific bends keep the two hands related without mirroring
// vessels exactly. Both color and relief follow the same rest coordinates.
export const handVeinGLSL = `
void handVessels(inout SkinSample s,vec2 uv,float side,float pixel,float mask,vec4 settings){
  if(mask<=0.||settings.x+settings.y<=0.||pixel>=5.)return;
  mask*=smoothstep(-46.,-23.,uv.y)*(1.-smoothstep(55.,75.,uv.y))*(1.-smoothstep(2.,5.,pixel));
  if(mask<=0.)return;
  // The broad collecting path is visible through a thicker layer over
  // the metacarpals. The extra attenuation follows the swept vein chart.
  float cover=footGauss((uv.y-38.)/17.)*footGauss((uv.x-6.)/15.);
  float layoutMix=settings.w-.5;
  float distal=smoothstep(17.,72.,uv.y);
  uv.x-=layoutMix*mix(24.,4.,distal);
  uv+=vec2(1.85,1.43)*sin(.047*uv.yx+.028*uv+side*vec2(1.3,2.3)+layoutMix*4.);
  uv+=vec2(.61,.55)*sin(.141*uv.yx-.061*uv-side+layoutMix*6.);
  float width=settings.z*(1.+.09*sin(.137*uv.y-.08*uv.x+side));
  float central=.61+.39*smoothstep(-.48,-.07,layoutMix);
  float lateral=.48+.92*(1.-smoothstep(-.5,.01,layoutMix))+.27*smoothstep(.19,.5,layoutMix);
  vec2 field=vec2(0.);
${handVeinRoutes.map(routeGLSL).join('\n')}
  field=sqrt(sqrt(field));
  // Buried segments retain a diffuse color after the skin above them
  // flattens. Attenuate reflected light, never add blue to the albedo.
  float crest=.80+.17*sin(.090*uv.y+.074*uv.x+side)+.09*sin(.164*uv.y-.051*uv.x);
  vec3 extinction=mix(vec3(.32,.110,.066),vec3(.285,.146,.117),crest);
  extinction*=1.+cover*vec3(.40,1.15,.72);
  float absorb=mask*settings.x*field.x*(.55+.5*crest);
  s.pigment*=exp(-extinction*absorb);
  float ridge=mask*settings.y*field.y*crest*crest;
  // One studio height unit is 0.105 mm.
  s.height+=6.2*ridge/(1.+.45*ridge);
}
`
