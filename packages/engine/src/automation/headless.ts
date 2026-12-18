// @ts-nocheck -- phase-1 untyped; remove when typed (batch P2)
// Headless automation surface for exhuman (see README.md and apps/server/API.md).
// The exhuman daemon opens editor.html?qa=1 in a headless browser, waits for the
// editor's own ready signal and then imports this module. It installs
// `window.exhuman`, which drives the same editor functions the panels call,
// without dialogs, pickers or DOM clicks. Nothing here is loaded by the
// normal editor or included in the web build.
import {photo} from '../app/photo.ts'
import {bundle, readProject} from '../app/storage.ts'
import {exportAsset, measurements} from '../app/export.ts'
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
import {writeJoint} from '../app/pose-gizmo.ts'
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
import {setClock} from '../platform/clock.ts'
import {hex, irisSwatch} from './eye-names.ts'

// The user accepts the publisher terms with `exh setup --accept-terms`; exhuman
// returns the notice with every covered export instead of opening this dialog.
const exportConsentKey = 'humanoit.export.character.2026-12-10'

export const modules = {
  photo,
  bundle,
  readProject,
  exportAsset,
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
  async eyeSwatch(entry) {
    const iris = entry.EyeLeft.Iris
    const {primary, secondary} = await irisColors(iris)
    return {
      ...irisSwatch(primary, secondary, iris.ColorBlend, iris.BlendMethod),
      primary: hex(primary),
      secondary: hex(secondary),
    }
  },
  // #rrggbb (sRGB) → linear [r,g,b,1], the format Creator makeup and lash dye use.
  linearColor: hex => [...new Color(hex).toArray(), 1],
  // linear [r,g,b(,a)] → #rrggbb (sRGB), for reporting those colors back.
  hexColor: rgb => '#' + new Color(rgb[0], rgb[1], rgb[2]).getHexString(),
}

// Agents name controls by label ("High Hip", "high-hip", "highHip") or id.
export const keyOf = label =>
  String(label)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
const loose = text =>
  String(text)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
export function findControl(list, key, kind = 'control') {
  const wanted = loose(key)
  const match =
    list.find(c => String(c.id) === String(key)) ??
    list.find(c => loose(c.id) === wanted) ??
    list.find(c => loose(c.label) === wanted)
  if (!match)
    throw Error('Unknown ' + kind + ' "' + key + '". Valid: ' + list.map(c => keyOf(c.label ?? c.id)).join(', '))
  return match
}
export const round = (v, d = 2) => (Number.isFinite(v) ? Math.round(v * 10 ** d) / 10 ** d : v)

// Small seeded generator (mulberry32) for the preview effects that draw random numbers.
function seeded(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const frame = () => new Promise(resolve => requestAnimationFrame(() => resolve()))
const tick = () => new Promise(resolve => setTimeout(resolve, 20))

function toBase64(bytes) {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  let out = ''
  for (let i = 0; i < view.length; i += 0x8000) out += String.fromCharCode.apply(null, view.subarray(i, i + 0x8000))
  return btoa(out)
}
function fromBase64(text) {
  const raw = atob(text),
    bytes = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
  return bytes
}

export function install(ctx) {
  if (window.exhuman) return window.exhuman
  const downloads = []
  const click = HTMLAnchorElement.prototype.click
  // Exports end in ui.js download(): an <a download href=blob:> click. Keep the
  // blob for the daemon instead of handing it to the browser's download manager.
  HTMLAnchorElement.prototype.click = function () {
    if (this.download && this.href.startsWith('blob:')) {
      downloads.push({name: this.download, href: this.href})
      return
    }
    return click.call(this)
  }
  try {
    sessionStorage.setItem(exportConsentKey, 'accepted')
  } catch {}
  // Determinism: the same edits must give the same pixels on every run.
  // Each surface update is a whole second after the previous one, so foot
  // pressure recovery is always settled instead of following wall time.
  let second = 0
  setClock(() => (second += 1))
  // Eye glances and blinks draw their pattern from a seed when motion starts.
  ctx.eyes?.seed?.(seeded(0x65786875))
  // The viewport fills the page, so the page size sets the render aspect.
  const style = document.createElement('style')
  style.textContent =
    '.canvas-host{position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;z-index:2147483000}'
  document.head.append(style)

  // ctx.edit and ctx.task report failures through ctx.error (a toast) and
  // never rethrow. Collect them so a command can fail with the real message.
  let errors = null,
    notices = null
  const originalError = ctx.error,
    originalNotify = ctx.notify
  ctx.error = e => {
    if (errors) errors.push(e)
    else originalError.call(ctx, e)
  }
  ctx.notify = (label, error = false) => {
    if (notices) notices.push({message: String(label), error: !!error})
    return originalNotify.call(ctx, label, error)
  }

  function busy() {
    if (document.documentElement.dataset.ready !== 'true') return 'Editor is still starting.'
    if (ctx.loading) return 'Editor task running.'
    if (ctx.pending) return 'An edit is in progress.'
    if (ctx.clothing?.baking) return 'Clothing bake running.'
    if (ctx.motion?.loading) return 'Animation clip loading.'
  }
  async function wait(reasonFor, timeout = 180000) {
    const start = performance.now()
    for (let reason = reasonFor(); reason; reason = reasonFor()) {
      if (performance.now() - start > timeout)
        throw Error('Editor stayed busy for ' + Math.round(timeout / 1000) + ' s: ' + reason)
      await tick()
    }
    await ctx.stage?.figure?.surface?.library?.ready?.()
  }
  // The editor accepts the next edit. Background hair work does not count:
  // another edit replaces it, and state never depends on it.
  const idle = timeout => wait(busy, timeout)
  // The picture is final too: lock bakes and strand tests have finished.
  const settled = timeout =>
    wait(() => busy() || (ctx.stage?.figure?.studio?.settling ? 'Hair is settling.' : undefined), timeout)
  // Run one operation and fail with the editor's own message if it reported one.
  async function guard(fn) {
    if (errors) return fn()
    errors = []
    notices = []
    try {
      const result = await fn()
      await idle()
      const failure = errors.find(Boolean)
      if (failure) throw failure instanceof Error ? failure : Error(String(failure?.message || failure))
      return result
    } finally {
      const seen = notices
      errors = null
      notices = null
      api.lastNotices = seen.filter(n => !n.error).map(n => n.message)
    }
  }
  async function edit(write, options = {}) {
    await idle()
    return guard(() => {
      ctx.edit(write, 'commit', options)
    })
  }
  async function replace(state, options = {}) {
    await idle()
    return guard(() => ctx.replace(state, {fit: false, keep: true, id: ctx.saveId, ...options}))
  }
  async function task(label, fn) {
    await idle()
    return guard(() => ctx.task(label, fn))
  }
  const snapshot = () => ctx.snapshot()
  // Exact restore, the same path the editor's own undo uses.
  async function restore(state) {
    await idle()
    const next = structuredClone(state)
    const fit = next.preset !== ctx.s.preset
    // setup() takes the history scope from the origin; a session resumed on a
    // fresh page must keep the scope stored in its state.
    let origin = ctx.origin
    if (origin?.state && next.hairHistoryId && origin.state.hairHistoryId !== next.hairHistoryId) {
      origin = {...origin, state: {...origin.state, hairHistoryId: next.hairHistoryId}}
    }
    return guard(() => ctx.setup(next, {fit, origin, restore: true}))
  }
  async function openProject(base64) {
    await idle()
    const library = (await engineFor('epic')).library
    const state = await readProject(fromBase64(base64), library)
    await guard(() => ctx.replace(state, {newProject: true}))
    return {name: ctx.s.name}
  }
  async function saveProject() {
    await idle()
    const state = ctx.snapshot(true)
    return {name: state.name, base64: toBase64(await bundle(state))}
  }
  // format: png (default), jpeg or webp (quality 0..1) — the web UI's preview frames use jpeg.
  // settle:false draws the hair as it is now; live preview frames must not block editing.
  async function render({
    view = 'front',
    crop = 'full',
    camera,
    width = 1024,
    height = 1024,
    transparent = false,
    background,
    format = 'png',
    quality = 0.85,
    settle = true,
  } = {}) {
    await (settle ? settled() : idle())
    const {stage} = ctx
    ctx.view.stop()
    ctx.motion?.pause?.()
    if (camera) {
      ctx.view.restore({position: camera.position, target: camera.target, up: camera.up})
    } else {
      ctx.focus(crop, false)
      if (view) ctx.view.orient(view, false)
    }
    await frame()
    const floors = stage.floors || [stage.floor.floor],
      shown = floors.map(f => f.visible)
    const clear = transparent || !!background
    let canvas
    try {
      if (transparent) for (const floor of floors) floor.visible = false
      // Renders hold the eyes at rest like exports do, so playback timing never shows.
      const shoot = () => photo(ctx, Infinity, false, clear, Math.max(width, height))
      canvas = ctx.eyes ? await ctx.eyes.still(shoot) : shoot()
    } finally {
      floors.forEach((floor, i) => (floor.visible = shown[i]))
      stage.render()
    }
    if (background) {
      const out = document.createElement('canvas')
      out.width = canvas.width
      out.height = canvas.height
      const g = out.getContext('2d')
      g.fillStyle = background
      g.fillRect(0, 0, out.width, out.height)
      g.drawImage(canvas, 0, 0)
      canvas = out
    }
    const url = canvas.toDataURL(
      format === 'jpeg' ? 'image/jpeg' : format === 'webp' ? 'image/webp' : 'image/png',
      quality,
    )
    return {
      width: canvas.width,
      height: canvas.height,
      base64: url.slice(url.indexOf(',') + 1),
      camera: ctx.view.save(ctx.crop, ctx.side),
    }
  }
  // Compose several base64 PNG tiles into one labelled contact sheet.
  async function sheet(tiles, {columns, tileWidth, tileHeight, background = '#1c1a18', label = true}) {
    const rows = Math.ceil(tiles.length / columns),
      bar = label ? Math.round(tileHeight * 0.07) : 0
    const out = document.createElement('canvas')
    out.width = columns * tileWidth
    out.height = rows * (tileHeight + bar)
    const g = out.getContext('2d')
    g.fillStyle = background
    g.fillRect(0, 0, out.width, out.height)
    for (const [i, tile] of tiles.entries()) {
      const image = new Image()
      image.src = 'data:image/png;base64,' + tile.base64
      await image.decode()
      const x = (i % columns) * tileWidth,
        y = Math.floor(i / columns) * (tileHeight + bar)
      g.drawImage(image, x, y + bar, tileWidth, tileHeight)
      if (label) {
        g.fillStyle = '#e8e2da'
        g.font = Math.round(bar * 0.62) + 'px sans-serif'
        g.textBaseline = 'middle'
        g.fillText(tile.label, x + bar * 0.4, y + bar * 0.55)
      }
    }
    const url = out.toDataURL('image/png')
    return {width: out.width, height: out.height, base64: url.slice(url.indexOf(',') + 1)}
  }
  async function exportFile(kind, {resolution} = {}) {
    await settled()
    downloads.length = 0
    const previous = ctx.resolution
    if (resolution) ctx.resolution = resolution
    try {
      const result = await guard(() => exportAsset(ctx, kind))
      if (result === false) throw Error('Export was declined by the editor.')
    } finally {
      ctx.resolution = previous
    }
    const file = downloads.at(-1)
    if (!file) throw Error('The editor produced no file for this export.')
    const bytes = new Uint8Array(await (await fetch(file.href)).arrayBuffer())
    return {name: file.name, bytes: bytes.length, base64: toBase64(bytes), notices: api.lastNotices}
  }
  const api = {
    version: 1,
    ctx,
    modules,
    lastNotices: [],
    keyOf,
    findControl,
    round,
    busy,
    idle,
    settled,
    guard,
    edit,
    replace,
    task,
    snapshot,
    restore,
    openProject,
    saveProject,
    render,
    sheet,
    exportFile,
    toBase64,
    fromBase64,
    get engine() {
      return ctx.s.engine
    },
  }
  window.exhuman = api
  return api
}
