import type {EditorState} from '../types/state.ts'

// The master switch hides a whole outfit without changing individual layers.
// Hidden alternatives and files sitting in the import slots aren't worn.
export function hasClothing({
  engine,
  wardrobe,
  attachments,
  look,
}: Pick<EditorState, 'engine' | 'wardrobe' | 'attachments' | 'look'>) {
  if (look.stockings > 0) return true
  if (engine === 'momentum') return false
  if (wardrobe?.items.some(item => item.visible !== false)) return true
  if (look.skirt && (!look.bottom || look.bottom === 'none')) return true
  if (look.outer === 'warmup' || look.bottom === 'trousers' || look.bottom === 'longskirt' || look.head === 'scarf')
    return true
  return (['outer', 'bottom', 'head'] as const).some(slot => look[slot] === 'custom' && attachments?.[slot])
}
