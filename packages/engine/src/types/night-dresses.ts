// Night garments from the mesh top to the velvet band: pendant chains, the plaid mini and dress,
// the slip dress, the tour tee, the night tights and the surface profiles. Nothing here names a
// DOM-only type or imports `context.ts` or `stage.ts`, because worker programs reach this file.
import type {Vector3} from 'three'
import type {NightBody, NightFrame, GridPanel} from './night-outerwear.ts'
import type {FitRegions} from './state.ts'

// ---------------------------------------------------------------------------------------------
// Pendant chains (`pendant-chain.ts`, `pendant.ts`, `lockChain.ts`)

/** Fit parameters of a necklace's `whole` region (`pendant-chain.ts` `necklace`). */
export type NecklaceFit = {
  length: number
  offset: number
}

/** Where a strand's lowest link hangs, in the slanted plane of the upper chest. */
export interface PendantAnchor {
  p: Vector3
  down: Vector3
  normal: Vector3
}

/** One strand builder returned by `necklace` (drop and pendant length in mm). */
export type NecklaceChain = (
  key: string,
  drop: number,
  count: number,
  radius: number,
  roundness?: number,
  pendantLength?: number,
) => PendantAnchor

/** The bail, trim and pendant builders returned by `charm` (dimensions in mm). */
export interface PendantCharm {
  at(x: number, y: number, z?: number): Vector3
  bar(x: number, y: number, w: number, h: number, t: number, depth?: number, region?: string): void
  loop(y: number, r: number, w: number, edge?: boolean, h?: number): void
  stone(y: number, w: number, h: number, x?: number, z?: number, region?: string, taper?: number): void
}

// ---------------------------------------------------------------------------------------------
// Skirts, dresses and the tour tee

/** Fit regions of `plaidMini.ts`. */
export type PlaidMiniRegions = FitRegions<{
  whole: {length: number; ease: number}
  pleats: {roundness: number}
  waistband: {height: number}
}>

/** Fit regions of `tourTee.ts`. */
export type TourTeeRegions = FitRegions<{
  whole: {ease: number; length: number}
  sleeves: {length: number}
}>

/** Fit parameters of the `whole` region of `plaidDress.ts` and `slipDress.ts`. */
export type DressFit = {
  ease: number
  length: number
}

/** One quarter of the plaid dress bodice: midriff and bodice panels and their face (1 front, -1 back). */
export interface PlaidDressQuarter {
  mid: GridPanel
  top: GridPanel
  face: number
}

/** The settle node `sand-finish.ts` `settle` hangs on a grid cell; `slipDress.ts` reads its fold. */
export interface SettledNode {
  fold: number
}

/** The frame `plaidDress.ts` `pose` reads, with the epic frame's `seated` flag. */
export type SeatedNightFrame = NightFrame & {seated?: boolean}

// ---------------------------------------------------------------------------------------------
// Night hosts (`night-surface.ts`, `night-hosiery.ts`)

/** The design fields `surfaceProfile` reads from a night garment module. */
export interface NightSurfaceDesign {
  regions: Record<string, {fabric: string; material?: {metalness?: number}}>
}

/** A grain sample chosen by `surfaceProfile`: repeat, relief, roughness variance, cavity contrast. */
export interface NightSurfaceProfile {
  name: string
  fabric: string
  params: number[]
}

/** The body `dyeNightTights` places stocking runs on (`anchor` keys the cached placements). */
export type HosieryBody = NightBody & {anchor?: Float32Array}
