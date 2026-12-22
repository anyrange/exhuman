import {normalizeMaterial, shaderDefaults} from './shader-settings.ts'
import type {GarmentRegion} from '../types/state.ts'
import type {StockingItem} from '../types/damage.ts'

// Keep the same thread and dye through the ankle, with a denser heel and a
// sheer toe cap. Fit, contact, strength, existing tears and side stay intact.
export function applySheerKnit<T extends StockingItem>(item: T, version: 1 | 2 | ((name: string) => 1 | 2) = 2): T {
  if (item?.type !== 'stocking') throw new TypeError('Expected a stocking garment')
  const yarn = {
    ...shaderDefaults('hosiery'),
    color: '#514950',
    roughness: 0.71,
    specularStrength: 0.39,
    secondaryTint: '#a8e8fb',
    rimColor: '#a1c0d2',
  }
  for (const [name, opacity] of Object.entries({whole: 0.81, leg: 0.81, heel: 0.89, toe: 0.86})) {
    const knitVersion = typeof version === 'function' ? version(name) : version
    item.regions[name].material =
      knitVersion === 1 ? {...yarn, opacity} : normalizeMaterial({...yarn, opacity, knitVersion})
  }
  return item
}

function legacyKnit([key, {material}]: [string, GarmentRegion]): boolean {
  return key !== 'band' && material.shader === 'hosiery' && (material.knitVersion ?? 1) === 1
}
export function canUpgradeSheerKnit(item?: StockingItem | null): boolean {
  return item?.type === 'stocking' && Object.entries(item.regions).some(legacyKnit)
}

// Upgrade in place, retaining the old multiplier and all edited appearance
// values. A band or a replacement fabric keeps its own material.
export function upgradeSheerKnit<T extends StockingItem>(item: T): T {
  if (item?.type !== 'stocking') throw new TypeError('Expected a stocking garment')
  for (const [, region] of Object.entries(item.regions).filter(legacyKnit)) {
    region.material = normalizeMaterial({...region.material, knitVersion: 2})
  }
  return item
}
