// A young woman in a washed hoodie and loose jeans.
//   exh --session weekend run examples/weekend.js --views front,three-quarter,back,face --out out/
character({
  preset: 'asian',
  name: 'Weekend',
  body: {height: 170, waist: 65, hip: 93},
  face: {eyeSize: 14, eyeTilt: 10, noseWidth: -14, cheekbone: 16, upperLip: 12, lowerLip: 10, jawWidth: -12},
  skin: {tone: '#d9a184', finish: 'Dewy', skinFreckles: 34, skinFlush: 40},
  eyes: {eyeColor: '#5c7a4a', eyePupil: 34},
  brows: {color: '#3a261c', density: 74, lift: 12},
  lashes: {shape: 'LongSlightCurl'},
  lips: {lipColor: '#b5626a', lipTint: 26, lipGloss: 42},
  hair: {style: 'lob', color: '#4a2c1d'},
  outfit: [
    {garment: 'hoodie', color: '#7c8f86', regions: {ribbing: '#6d8077', cord: '#efe9dc'}},
    {garment: 'cargo', color: '#5b6f86'},
    {garment: 'canvasLow', color: '#efe9dc'},
    'silverStack',
  ],
  pose: 'contrapposto',
  hands: {polish: '#2f4a3f'},
  expression: {preset: 'smile', gaze: [0.1, 0]},
  scene: {light: 'softbox', backdrop: '#d8d2c6'},
})
