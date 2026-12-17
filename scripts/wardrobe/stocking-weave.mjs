import {addonOutput} from '../../services/addon-path.mjs'
// Offline import. Run with the updated Stocking Tears project zip.
// Keep the complete repeat (about 102 warp ends by 116 weft picks) so that
// the material uses the original UV scale and yarn spacing, including drift.
import {execFileSync} from 'node:child_process'
import {writeFileSync} from 'node:fs'

const zip=process.argv[2]
if(!zip)throw Error('Pass the updated Stocking Tears project zip as the first argument.')
const source='Assets/Girl_Leg/JK/Fabric_Linen_Normal.png'
const input=execFileSync('unzip',['-p',zip,source],{maxBuffer:32<<20})
if(input.readUInt32BE(16)!==4096||input.readUInt32BE(20)!==4096||input[25]!==3)
  throw Error('Expected the 4096-square indexed linen normal.')

// The original channels are linear tangent normals, +Y up. Assign the color
// space without transforming bytes. Wrap the filter footprint across the edges,
// then quantize back to the donor's palette without adding dither to the yarn.
const png=execFileSync('magick',['png:-','-write','mpr:palette','-set','colorspace','RGB',
  '-virtual-pixel','tile','-filter','Lanczos','-distort','Resize','1024x1024',
  '-set','colorspace','sRGB','-dither','None','-remap','mpr:palette',
  '-depth','8','-strip','PNG8:-'],{input,maxBuffer:4<<20})
if(png.readUInt32BE(16)!==1024||png.readUInt32BE(20)!==1024||png[25]!==3)
  throw Error('Unexpected weave texture format.')
writeFileSync(addonOutput('stockings/stocking-weave.png'),png)
