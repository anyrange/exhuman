// One character in several outfits: each is rendered, and the first one stays on.
//   exh --session lineup run examples/lineup.js --args '{"color":"#7a2e3a"}'
const color = args.color ?? '#2f4858'
const looks = {
  studio: ['longTee', {garment: 'capri', color}],
  office: [{garment: 'knitCrew', color}, 'trousers', 'canvasLow'],
  evening: [{garment: 'slipDress', color}, 'pendant', 'boots'],
}

character({
  preset: 'asian',
  hair: {style: 'bob', color: '#241a17'},
  pose: 'relaxed',
  scene: {light: 'softbox', backdrop: '#cfd3d6'},
})

for (const [name, outfit] of Object.entries(looks)) {
  character({outfit})
  const {path} = await render('three-quarter', {width: 768, height: 1024})
  log(name, path.split('/').pop())
}
character({outfit: looks.studio})
