// hair.params: hairstyle, color, groom parameters, brows, stubble and lashes, read from the state.
import {
  beardReport,
  GROOM_RANGES,
  GROOM_ZONE_IDS,
  GROOM_ZONE_KEYS,
  LASH_DEFAULTS,
  LASH_SHAPES,
} from '@exhuman/contracts'
import * as Effect from 'effect/Effect'
import {section} from '../journal.ts'
import type {SessionHandlers} from './handler.ts'

// Procedural stubble (portrait/stubble.ts): look.stubble<Zone>, with these defaults.
const STUBBLE_ZONES = {mustache: 100, chin: 100, jaw: 100, cheeks: 70, neck: 45}
const stubbleKey = (zone: string) => 'stubble' + zone[0]!.toUpperCase() + zone.slice(1)

const hexOfLinear = (color: readonly number[]) =>
  '#' +
  [0, 1, 2]
    .map(index => {
      const channel = Math.min(1, Math.max(0, color[index] ?? 0))
      const encoded = channel <= 0.0031308 ? channel * 12.92 : 1.055 * channel ** (1 / 2.4) - 0.055
      return Math.round(encoded * 255)
        .toString(16)
        .padStart(2, '0')
    })
    .join('')

export const hairHandlers: SessionHandlers = {
  'hair.params': ({session}) =>
    Effect.map(session.readState, state => {
      const look = section(state, 'look')
      const g = look.groom
      const studio = look.hair === 'studio' && g
      return {
        style: studio
          ? {id: g.cut ?? null, name: g.title ?? g.cut ?? null, libraryId: g.libraryId || null}
          : {id: look.hair && look.hair !== 'none' ? look.hair : 'none', name: null},
        color: look.hair && look.hair !== 'none' ? (look.hairColor ?? null) : null,
        rootColor: g?.rootColor ?? null,
        rootLength: g?.rootColor ? (g.rootLength ?? 0) : null,
        rootFeather: g?.rootColor ? (g.rootFeather ?? 14) : null,
        accent: g?.accent ?? null,
        streaks: g?.edits?.find((edit: {streaks?: number}) => edit.streaks)?.streaks ?? 0,
        renderMode: g?.renderMode ?? null,
        groom: g
          ? Object.entries(GROOM_RANGES).map(([key, [min, max]]) => ({
              key,
              min,
              max,
              value: g[key] ?? null,
              zoned: GROOM_ZONE_KEYS.some(zoned => zoned === key),
            }))
          : [],
        zones: g
          ? Object.fromEntries(
              Object.entries(GROOM_ZONE_IDS).map(([zone, id]) => [
                zone,
                Object.fromEntries(GROOM_ZONE_KEYS.map(k => [k, g.zones?.[id]?.[k] ?? null])),
              ]),
            )
          : null,
        brows: {
          color: look.browColor ?? null,
          density: look.browDensity ?? null,
          length: look.browLength ?? null,
          softness: look.browSoftness ?? null,
          lift: look.browLift ?? 0,
          thickness: look.browThickness ?? 50,
          arch: look.browArch ?? 50,
          ranges: {
            density: [0, 100],
            length: [0, 100],
            softness: [0, 100],
            lift: [0, 100],
            thickness: [0, 100],
            arch: [0, 100],
          },
        },
        stubble: {
          amount: look.stubble ?? 0,
          color: look.stubbleColor ?? 'hair',
          scalp: look.scalpShade ?? 0,
          zones: {
            ...Object.fromEntries(
              Object.entries(STUBBLE_ZONES).map(([zone, d]) => [zone, look[stubbleKey(zone)] ?? d]),
            ),
            soul: look.stubbleSoul ?? look.stubbleChin ?? STUBBLE_ZONES.chin,
          },
          range: [0, 100],
        },
        beard: beardReport(look),
        lashes: {
          shape: section(state, 'head').lashes ?? 'default',
          shapes: LASH_SHAPES,
          values: Object.fromEntries(
            Object.entries(LASH_DEFAULTS).map(([k, initial]) => [k, look.creatorLashes?.[k] ?? initial]),
          ),
          defaults: LASH_DEFAULTS,
          dye: look.creatorLashes?.DyeColor ? hexOfLinear(look.creatorLashes.DyeColor) : null,
          range: [0, 1],
        },
      }
    }),
}
