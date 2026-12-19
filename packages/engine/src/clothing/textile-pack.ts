import tables from '../epic/tables.ts'

// The private service and Companion supply only verified catalog keys.
// No URL is requested for a missing map or on older installations.
const installed = new Set<string>(tables.textiles as Iterable<string> | undefined)
export function textileURL(name: string): string | null {
  return installed.has('Addons/textiles/' + name + '.png') ? '/textiles/' + name + '.png' : null
}
