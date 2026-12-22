import {Group} from 'three'
import {createTailored} from './tailor.ts'
import {contactLimit} from './ease.ts'
import {createSatin} from './satin.ts'
import {createWrap} from './wrap.ts'
import {loadGarment, readLocalGLB} from './import.ts'
import type {Mesh} from 'three'
import type {
  ContactLimit,
  GLBInput,
  GarmentImportInfo,
  GarmentImportOptions,
  ImportedGarment,
  WardrobeBody,
  WardrobeFrame,
  WardrobeLook,
  WardrobePiece,
} from '../types/conform.ts'

export const wardrobeItems = {
  outer: [
    {id: 'none', name: 'No outer layer'},
    {id: 'warmup', name: 'Warm-up jacket'},
  ],
  bottom: [
    {id: 'none', name: 'No bottoms'},
    {id: 'trousers', name: 'Track trousers'},
    {id: 'longskirt', name: 'Satin skirt'},
  ],
  head: [
    {id: 'none', name: 'No headwear'},
    {id: 'scarf', name: 'Draped headscarf'},
  ],
}
const factories: Record<string, (body: WardrobeBody) => WardrobePiece> = {
  scarf: createWrap,
  longskirt: createSatin,
  warmup: body => createTailored(body, true),
  trousers: body => createTailored(body, false),
}
export function createWardrobe(body: WardrobeBody) {
  const group = new Group(),
    stock = new Map<string, WardrobePiece>(),
    imports = new Map<string, ImportedGarment>()
  group.name = 'Wardrobe'
  let safety: ReturnType<typeof contactLimit> | undefined
  const pending = new Map<string, symbol>()
  let disposed = false
  function add(
    slot: string,
    id: string | undefined,
    m: WardrobeFrame,
    look: WardrobeLook,
    limit: ContactLimit | null,
    coat?: ArrayLike<number>,
  ) {
    if (!id || id === 'none') return
    if (id !== 'custom' && !stock.has(id) && factories[id]) stock.set(id, factories[id](body))
    const piece = id === 'custom' ? imports.get(slot) : stock.get(id)
    if (!piece) return
    const mesh = piece.update(m, look, limit, coat)
    group.add(mesh)
    return mesh
  }
  function update(m: WardrobeFrame, look: WardrobeLook = {}): void {
    group.clear()
    group.visible = look.clothing !== false
    if (!group.visible) return
    const limit = look.outer === 'warmup' || look.bottom === 'trousers' ? (safety ??= contactLimit(body))(m) : null
    add('bottom', look.bottom, m, look, limit)
    const coat = add('outer', look.outer, m, look, limit)
    add('head', look.head, m, look, limit, (coat as Mesh | undefined)?.geometry?.attributes.position.array)
  }
  async function importGLB(bytes: GLBInput, options: GarmentImportOptions = {}): Promise<GarmentImportInfo> {
    const slot = options.slot || 'outer'
    if (disposed) throw Error('Wardrobe has been disposed.')
    const request = Symbol()
    pending.set(slot, request)
    const ready = await loadGarment(body, bytes, options)
    if (disposed || pending.get(slot) !== request) {
      ready.dispose()
      throw Error('A newer garment selection replaced this import.')
    }
    removeImport(slot)
    imports.set(slot, ready)
    return ready.info
  }
  function removeImport(slot: string): void {
    pending.delete(slot)
    imports.get(slot)?.dispose()
    imports.delete(slot)
  }
  function dispose() {
    disposed = true
    for (const piece of stock.values()) piece.dispose()
    for (const slot of imports.keys()) removeImport(slot)
    stock.clear()
    group.clear()
    group.removeFromParent()
  }
  return {group, update, dispose, importGLB, removeImport, readLocalGLB}
}
