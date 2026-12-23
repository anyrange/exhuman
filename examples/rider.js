// A broad man with a full beard in a leather jacket over a white T-shirt, jeans, boots and a beanie.
//   exh --session rider run examples/rider.js --views front,three-quarter,back,face --out out/
character({
  preset: 'neutral',
  name: 'Rider',
  body: {masculineFeminine: -1.7, muscularity: 0.6, height: 186, waist: 88, chest: 108},
  face: {jawWidth: 24, chinWidth: 18, browDepth: 20, noseWidth: 10, noseLength: 10, cheekbone: 12, eyeOpen: -14},
  skin: {tone: '#c28a68', finish: 'Soft matte', skinSun: 20, skinLines: 45},
  eyes: {eyeColor: '#4d6b82'},
  brows: {color: '#3a2a20', density: 92, length: 20},
  lips: {lipColor: '#a8685c', lipGloss: 8},
  hair: {style: 'Hair_S_Casual', color: '#3a2a20'},
  beard: {style: 'full', length: 22, gray: 25},
  outfit: [
    'motoJacket',
    {garment: 'plainTee', color: '#e8e4da'},
    {garment: 'cargo', color: '#4a4f57'},
    'boots',
    {garment: 'beanie', color: '#8a3b2b'},
  ],
  pose: 'relaxed',
  scene: {light: 'daylight', backdrop: '#8f969b'},
})
