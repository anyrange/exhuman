/** Offline head-only checks. Arguments select the names of scenarios below. */
const scenarios={
  ExpressionA:[{preset:'ue:Aera',hfVariant:25,hfStrength:.76,expression:'laugh',lashes:'LongCurl'},'.31,bun,-.72,head'],
  ExpressionB:[{preset:'ue:Bruce',hfVariant:48,hfStrength:.64,expression:'concern',values:{noseWidth:-67,faceWidth:74,jawWidth:58}},'-.23,crop,.76,head,342218,c99d79'],
  ExpressionC:[{preset:'ue:Sook-ja',hfVariant:117,expression:'surprise',lashes:'ShortThin'},'.41,bun,-.59,head,402b27,d1a48f'],
  ExpressionD:[{preset:'ue:Omari',hfVariant:153,hfStrength:.82,expression:'teeth',teeth:{spacing:.56,variant:8,variation:.66}},'-.26,crop,.64,head,231d1d,89543e'],
  ExpressionE:[{preset:'ue:Jelena',hfVariant:12,values:{eyeSize:100,eyeSpace:-70,eyeOpen:86,noseDepth:-71,mouthWidth:76},expression:'blink'},'.21,bun,-.73,head'],
  ExpressionF:[{preset:'ue:Tuya',hfVariant:75,values:{eyeSize:95,eyeSpace:76,noseDepth:80,cheekVolume:85},expression:'smile',lashes:'LongThickCurl'},'-.08,bun,-.73,head'],
  ExpressionG:[{preset:'ue:Grace',hfVariant:48,hfStrength:1,values:{eyeSize:-100,eyeSpace:100,jawWidth:-100,mouthWidth:-100},expression:'laugh'},'.17,bun,-.59,head'],
  ExpressionH:[{preset:'ue:Bo',hfVariant:55,values:{eyeHeight:84,earSize:90,jawWidth:93,chinLength:-99,noseWidth:100},expression:'surprise'},'-.13,crop,.75,head,261818,bd8b76'],
  ShapeClean:[{preset:'ue:Ada'},'-.28,bun,-.76,face'],
  ShapeSoft:[{preset:'ue:Ada',hfVariant:117,hfStrength:.79},'-.28,bun,-.76,face'],
  ShapeAged:[{preset:'ue:Ada',hfVariant:48,hfStrength:.85},'-.28,bun,-.76,face'],
  ShapeBlend:[{preset:'ue:Ada',hfVariant:25,hfStrength:.82,hfRegions:{mouth:0,cheek_L:.5}},'-.28,bun,-.76,face'],
  Tinted:[{preset:'ue:Ada',look:{eyeColor:'#448557',browColor:'#71412d',browDensity:44,skinFreckles:78,lipColor:'#993249',lipGloss:61,lipTint:58,skinTexture:84}},'.22,bun,-.68,head,502d1e,dda68e'],
  Detailed:[{preset:'ue:Aera',look:{eyeColor:'#457488',browColor:'#552f2c',browDensity:61,skinTexture:85,skinFreckles:44}},'.07,bun,-.76,face'],
  Blue:[{look:{eyeColor:'#4682b4',eyePupil:26,eyeIris:66,browColor:'#59372a',browDensity:45}},'0,bun,-.76,eyes'],
  NaturalLight:[{look:{eyeColor:'#648a75',eyePupil:34,eyeIris:46,browColor:'#694435',browDensity:35,skinRoughness:28,skinFreckles:56}},'.075,bun,-.52,eye'],
  NoBrow:[{look:{eyeColor:'#448557',eyePupil:68,browDensity:0}},'0,bun,-.76,eyes'],
  Default:[{},'.25,bun,-.76,head'],
  Origin:[{},'0,bun,-.76,head'],
  Iris:[{preset:'iris'},'.25,bun,-.76,head'],
  Lena:[{preset:'lena'},'-.25,bun,-.65,head'],
  Orion:[{preset:'orion'},'-.25,crop,.84,head,39251f,b77d5a'],
  Mira:[{preset:'mira'},'.24,bun,-.76,head,181415,835238'],
  Smile:[{preset:'iris',expression:'smile'},'.25,bun,-.76,head'],
  Laugh:[{preset:'lena',expression:'laugh'},'-.27,bun,-.76,head'],
  Surprise:[{expression:'surprise'},'0,bun,-.76,head'],
  Blink:[{expression:'blink'},'0,bun,-.76,eyes'],
  Wink:[{expression:{blinkL:1,smile:.72}},'0,bun,-.76,head'],
  Gaze:[{expression:{lookX:.82,lookY:.27}},'0,bun,-.76,eyes'],
  Concern:[{expression:'concern'},'0,bun,-.76,head'],
  Mouth:[{expression:'teeth'},'0,bun,-.76,lips'],
  Jaw:[{expression:{jawOpen:.85}},'0,bun,-.76,lips'],
  Teeth:[{expression:'teeth',teeth:{spacing:.8,overbite:.4,variant:3,variation:.68}},'.12,bun,-.76,teeth'],
  Natural:[{},'0,bun,-.76,eyes'],
  Thick:[{lashes:'LongThickCurl'},'0,bun,-.76,eyes'],
  Sparse:[{lashes:'ShortSparse'},'0,bun,-.76,eyes'],
  Lashes:[{lashes:'LongCurl'},'-.29,bun,-.76,eye'],
  Width:[{values:{faceWidth:100,temples:90,eyeSpace:92,cheekbone:87,jawWidth:99}},'0,crop,.9,head'],
  Pins:[{edits:{landmark_68:[0,4,5]},pins:['landmark_69']},'1.06,bun,-.76,wide'],
  Blended:[{preset:'ari',blend:{global:[{preset:'iris',weight:.2},{preset:'orion',weight:.25}],eye_L:{preset:'mira',weight:.93}}},'-.37,crop,.6,head']
}
const names=process.argv.slice(2)
if(!names.length)names.push(...Object.keys(scenarios))
const crop=new Set(['Bo','Bruce','Cameron','Dominic','Isaiah','Jorge','Kelvin','Lorenzo','Mateo','Mikel','Omari','Orlando','Trey','Victor','Walter'])
for(const name of names)if(!scenarios[name]){
  const [face,expression]=name.split('-portrait-')
  scenarios[name]=[{preset:'ue:'+face,expression},crop.has(face)?'-.25,crop,.84,head,39251f,c39375':'.25,bun,-.76,head']
}
const views=names.map(name=>name+'='+scenarios[name][1])
process.env.HEAD=JSON.stringify(Object.fromEntries(names.map(name=>[name,scenarios[name][0]])))
process.argv.splice(2,process.argv.length-2,...views)
await import('../portrait/review.mjs')
