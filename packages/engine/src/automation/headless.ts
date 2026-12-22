// The engine page's API for exhuman commands (see apps/server/API.md). `host/boot.ts` builds the
// engine services and calls `install`, which adds `window.exhuman`: the functions a command's `page`
// code may call, control lookup by label, and `guard`, which turns the engine's reported errors into
// failures.
import {measurements} from '../app/export.ts'
import {engineFor, stateFor} from '../app/runtime.ts'
import {surveyReport} from '../survey/index.ts'
import {estimated, pinned, forgetEstimate} from '../app/fit-targets.ts'
import {addGarmentPreset, addAccessory, garmentPresets, makeLook} from '../clothing/atelier.ts'
import {editRegion, removeGarment, setFabric, fabrics} from '../clothing/wardrobe.ts'
import {wearOutfit} from '../clothing/outfits.ts'
import {nightLooks} from '../content/night.ts'
import {installedGrooms, epicSettings} from '../hair-studio/epic-grooms.ts'
import {settings as groomSettings, cuts, validateGroom} from '../hair-studio/curves.ts'
import {faceSettings, expressionPresets, lashes} from '../head/catalog.ts'
import {digitControls, digitPresets} from '../extremities/controls.ts'
import {moods} from '../studio/rig-light.ts'
import {skinControls, skinGroups, skinLibrary, tones, finishes, applyFinish} from '../skin/parameters.ts'
import {eyePresets, checkedPair} from '../portrait/creator-eyes.ts'
import {eyeFields, paintEye} from '../portrait/eye-settings.ts'
import {views, crops} from '../studio/view.ts'
import {epicPoseControls, poseChoices} from '../app/models.ts'
import {writeJoint} from '../app/joint-edit.ts'
import {epicExportNotice, lipDetailNotice} from '../app/export-notice.ts'
import {clips} from '../motion/clip.ts'
import {breastControls, physicsControls, physicsSettings, breastSettings} from '../epic/breasts.ts'
import {gluteControls, gluteSettings} from '../epic/glutes.ts'
import {makeupTypes, makeupFor, checkedMakeup, skinLinear, shiftFoundation} from '../portrait/makeup.ts'
import {prepareMakeup, masksReady} from '../portrait/makeup-material.ts'
import {prepareEyeMaps, hasEyeMaps, irisColors} from '../portrait/eye-atlas.ts'
import {applyMaterialPreset, eyeLook} from '../portrait/eye-settings.ts'
import {setGaze} from '../app/gaze.ts'
import {anatomy} from '../head/anatomy.ts'
import {lashDefaults} from '../portrait/head-properties.ts'
import {appearanceControls} from '../portrait/complexion.ts'
import {accents} from '../portrait/accents.ts'
import {packWardrobe} from '../clothing/wardrobe.ts'
import {Color} from 'three'
import {hex, irisSwatch} from './eye-names.ts'

import type {CreatorEyeMaterial} from '../types/portrait.ts'
import type {CreatorEyePair} from '../types/state.ts'

// The user accepts the publisher terms with `exh setup --accept-terms`; exhuman
// returns the notice with every covered export instead of opening a dialog.
const exportConsentKey = 'humanoit.export.character.2026-12-10'

export const modules = {
  measurements,
  engineFor,
  stateFor,
  surveyReport,
  estimated,
  pinned,
  forgetEstimate,
  addGarmentPreset,
  addAccessory,
  garmentPresets,
  makeLook,
  editRegion,
  removeGarment,
  setFabric,
  fabrics,
  wearOutfit,
  nightLooks,
  installedGrooms,
  epicSettings,
  groomSettings,
  cuts,
  validateGroom,
  faceSettings,
  expressionPresets,
  lashes,
  digitControls,
  digitPresets,
  moods,
  skinControls,
  skinGroups,
  skinLibrary,
  tones,
  finishes,
  applyFinish,
  eyePresets,
  checkedPair,
  eyeFields,
  paintEye,
  views,
  crops,
  epicPoseControls,
  poseChoices,
  writeJoint,
  epicExportNotice,
  lipDetailNotice,
  clips,
  breastControls,
  physicsControls,
  physicsSettings,
  breastSettings,
  gluteControls,
  gluteSettings,
  makeupTypes,
  makeupFor,
  checkedMakeup,
  skinLinear,
  shiftFoundation,
  prepareMakeup,
  masksReady,
  prepareEyeMaps,
  hasEyeMaps,
  irisColors,
  applyMaterialPreset,
  eyeLook,
  setGaze,
  anatomy,
  lashDefaults,
  packWardrobe,
  // The Lips panel's controls: the base lip look plus its two shading accents (default 0).
  lipControls: [
    ...appearanceControls,
    ...accents.map(c => ({...c, type: 'range', min: 0, max: 100, step: 1, default: 0})),
  ].filter(c => c.group === 'Lips'),
  // A Creator eye preset in words: its iris colours from the installed chart and a colour name.
  async eyeSwatch(entry: CreatorEyePair) {
    const iris = entry.EyeLeft.Iris as CreatorEyeMaterial['Iris']
    const {primary, secondary} = (await irisColors(iris)) as Record<'primary' | 'secondary', [number, number, number]>
    return {
      ...irisSwatch(primary, secondary, iris.ColorBlend, iris.BlendMethod),
      primary: hex(primary),
      secondary: hex(secondary),
    }
  },
  // #rrggbb (sRGB) → linear [r,g,b,1], the format Creator makeup and lash dye use.
  linearColor: (hex: string) => [...new Color(hex).toArray(), 1],
  // linear [r,g,b(,a)] → #rrggbb (sRGB), for reporting those colors back.
  hexColor: (rgb: number[]) => '#' + new Color(rgb[0], rgb[1], rgb[2]).getHexString(),
}

/** Agents name controls by label ("High Hip", "high-hip", "highHip") or id. */
export const keyOf = (label: unknown): string =>
  String(label)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
const loose = (text: unknown): string =>
  String(text)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
export function findControl<T extends {id: string | number; label?: string | undefined}>(
  list: readonly T[],
  key: string,
  kind = 'control',
): T {
  const wanted = loose(key)
  const match =
    list.find(c => String(c.id) === String(key)) ??
    list.find(c => loose(c.id) === wanted) ??
    list.find(c => loose(c.label) === wanted)
  if (!match)
    throw Error('Unknown ' + kind + ' "' + key + '". Valid: ' + list.map(c => keyOf(c.label ?? c.id)).join(', '))
  return match
}
export const round = (v: number, d = 2): number => (Number.isFinite(v) ? Math.round(v * 10 ** d) / 10 ** d : v)

/** Small seeded generator (mulberry32) for the preview effects that draw random numbers. */
export function seeded(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function toBase64(view: Uint8Array): string {
  let out = ''
  for (let i = 0; i < view.length; i += 0x8000) out += String.fromCharCode(...view.subarray(i, i + 0x8000))
  return btoa(out)
}
export function fromBase64(text: string): Uint8Array<ArrayBuffer> {
  const raw = atob(text),
    bytes = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
  return bytes
}

/** The page reports failures here instead of throwing. */
export interface Reporter {
  error(error: unknown): void
  notify(label: string, error?: boolean): void
}

export interface Guard {
  /** Runs one operation, waits until the engine is idle, and fails with the first error it reported. */
  run<T>(fn: () => T | Promise<T>): Promise<T>
  /** What the last operation told the user, without the errors. */
  readonly notices: readonly string[]
}

/** Collects what `reporter` hears during an operation, so a command can fail with the real message. */
export function guardErrors(reporter: Reporter, idle: () => Promise<void>): Guard {
  let current: {errors: unknown[]; notices: string[]} | undefined
  let notices: readonly string[] = []
  const {error, notify} = reporter
  reporter.error = e => {
    if (current) current.errors.push(e)
    else error.call(reporter, e)
  }
  reporter.notify = (label, isError = false) => {
    if (current && !isError) current.notices.push(String(label))
    notify.call(reporter, label, isError)
  }
  return {
    async run(fn) {
      if (current) return fn()
      const seen = (current = {errors: [] as unknown[], notices: [] as string[]})
      try {
        const result = await fn()
        await idle()
        const failure = seen.errors.find(Boolean) as {message?: unknown} | undefined
        if (failure) throw failure instanceof Error ? failure : Error(String(failure.message || failure))
        return result
      } finally {
        current = undefined
        notices = seen.notices
      }
    },
    get notices() {
      return notices
    },
  }
}

/** Page setup that every render depends on: the viewport fills the page, so its size sets the aspect. */
export function preparePage(): void {
  try {
    sessionStorage.setItem(exportConsentKey, 'accepted')
  } catch {}
  const style = document.createElement('style')
  style.textContent =
    '.canvas-host{position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;z-index:2147483000}'
  document.head.append(style)
}
