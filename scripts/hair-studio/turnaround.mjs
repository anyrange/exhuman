// Pure request builder shared by the local server and offline preview.
import {pathToFileURL} from 'node:url'

export const cascade = 'Realistic flowing soft black hair with natural lustre, airy face-framing wisps and gently layered ends, with a near-center part and low crown volume. Smooth above the jaw, subtle loose elongated S waves below it, fine tapered ends to mid-chest. A heavy section falls IN FRONT of the wearer’s RIGHT shoulder (screen left in the front view). Tuck the other side behind the wearer’s LEFT ear, leaving a fine temple wisp. The main fall on that side stays BEHIND the left shoulder. Preserve this asymmetry.'
const cameras = {
  front:'Straight front view. Both shoulders level.',
  wearerLeft:'Exact profile showing the wearer’s LEFT ear. Face points to screen left.',
  back:'Straight rear view. The wearer’s left shoulder is on screen left.',
  wearerRight:'Exact profile showing the wearer’s RIGHT ear. Face points to screen right.'
}

export function turnaround({style=cascade, key='lime', views=['front','wearerLeft','back'], sideSlot}={}){
  if(typeof style!=='string'||!style.trim())throw Error('Describe a haircut.')
  if(!['lime','magenta'].includes(key))throw Error('Choose a contrasting mannequin color.')
  if(!Array.isArray(views)||views[0]!=='front'||new Set(views).size!==views.length||
     views.some(view=>!Object.hasOwn(cameras,view)))throw Error('Use distinct views starting with front.')
  const profile=views.some(view=>view.startsWith('wearer'))
  if(profile&&!['left','right'].includes(sideSlot))throw Error('Verify the Tripo slot for the wearer’s left profile.')
  const slots={front:'front',back:'back',wearerLeft:sideSlot,wearerRight:sideSlot==='left'?'right':'left'}
  const support=key==='lime'?'saturated lime green':'saturated magenta'
  const prompts=views.map(view=>({
    view,
    references:view==='front'?['blank-front']:['approved-front','blank-'+view],
    prompt:[
      view==='front'?'Place the haircut on the supplied blank bust. Preserve its proportions and framing.':
        'Image 1 is the approved front. Rotate the same haircut onto the blank bust in image 2. Match its camera and crop. Keep every lock on the same anatomical side, with the same length, wave phase, part and shoulder contact. Do not mirror or restyle.',
      cameras[view],style.trim(),
      'One realistic sculptural hairstyle on a smooth matte '+support+' adult mannequin with a blank face, simple ears, neck, shoulders and upper chest, all the same key color. Keep that color off the hair. Show connected locks with clear boundaries and natural taper.',
      'Square orthographic studio image. Center the entire silhouette at about 80% frame height. Leave space beyond every tip. Even diffuse light, opaque uniform light gray background. No color spill, cast shadow, skin, clothes, hands, props, text, grid or additional views.'
    ].join(' ')
  }))
  const input=view=>'<approved-'+view+'-file-token>'
  const multi=views.length>1
  return {
    revision:'mannequin-v1',previewOnly:true,key,prompts,
    endpoint:'/v3/generation/'+(multi?'multiview':'image')+'-to-model',
    body:{
      model:'P2-20260801',quad:false,face_limit:5000,
      texture:true,texture_quality:'standard',texture_alignment:'original_image',export_uv:true,pbr:false,
      model_seed:1289,texture_seed:1290,
      ...(multi?{inputs:views.map(view=>({[slots[view]]:input(view)}))}:{input:input('front')})
    }
  }
}

// Show both the baseline and a proposed mapping. The latter needs visual verification.
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  console.log(JSON.stringify({frontOnly:turnaround({views:['front']}),
    unverifiedLeftSlotExample:turnaround({sideSlot:'left'})},null,2))
}
