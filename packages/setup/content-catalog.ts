// The content library: optional files pinned by byte length and digest.
import files from './pack-files.json' with {type: 'json'}
import accessories from './accessory-catalog.json' with {type: 'json'}
import type {PackFile} from './types.ts'

const contentOrigin = 'https://humanoit.dev/library/'
export const contentItems = [
  {
    id: 'porcelain',
    version: 1,
    kind: 'skin',
    title: 'Soft Porcelain',
    publisher: 'Humanoit',
    revision: '352-b6ee93e729b81ed55b88fc9f5599908c621bd523b036131b0ee9b46eaa04cfa6',
    dependencies: ['character'],
    starter: true,
    distributable: true,
    terms: './licenses/index.html#porcelain',
    license: 'MIT',
    source: contentOrigin,
    use: 'Color, roughness and bump maps for Style → Skin.',
    keys: ['color', 'gray', 'normal'].map(name => 'Addons/skin/porcelain/' + name + '.png'),
  },
  {
    id: 'sora-05',
    version: 1,
    kind: 'face',
    title: 'Sora 05',
    publisher: 'Humanoit',
    revision: '162-278592f2d8e9c534225df37605fc9c1d24a217d70a363bc8a896c4abd51714dd',
    dependencies: ['character'],
    starter: true,
    distributable: true,
    terms: './licenses/index.html#library',
    license: 'Humanoit content terms',
    source: contentOrigin,
    use: 'Editable face, complexion, lips and neck fit for Face → Shape → Face presets.',
    keys: ['Addons/faces/sora-05.face'],
  },
  {
    id: 'shadow-blonde',
    version: 1,
    kind: 'hairstyle',
    title: 'Shadow Blonde · Layered Waves',
    publisher: 'Humanoit',
    revision: '260-36cbfc6e572a9b5df1538591a09d6e774dac82c895196cce42721eb3c70c556c',
    dependencies: ['character'],
    starter: true,
    distributable: true,
    terms: './licenses/index.html#library',
    license: 'Humanoit content terms',
    source: contentOrigin,
    use: 'Editable layered waves with dark roots for Hair → Hairstyle → Library.',
    strandSha256: 'e4cfa0fa964cc28c4384a9133553e5d188f32d342d74d69f188c04f16e162815',
    keys: ['Addons/hairstyles/shadow-blonde.jpg', 'Addons/hairstyles/shadow-blonde.hair'],
  },
  ...accessories.map(item => ({...item, kind: 'accessories', dependencies: ['character'], source: contentOrigin})),
].map(item =>
  Object.freeze({
    ...item,
    bytes: item.keys.reduce((sum, key) => sum + (files as Record<string, PackFile>)[key]!.bytes, 0),
  }),
)
export const contentFiles = new Map(contentItems.flatMap(item => item.keys.map((key, index) => [key, {item, index}])))
export const libraryItems = contentItems.filter(item => item.distributable)
