// @ts-nocheck -- phase-1 untyped; remove when typed (batch B20)
import tables from '../epic/tables.ts'

// The private service and Companion supply only verified catalog keys.
// No URL is requested for a missing map or on older installations.
const installed = new Set(tables.textiles)
export function textileURL(name) {
  return installed.has('Addons/textiles/' + name + '.png') ? '/textiles/' + name + '.png' : null
}
