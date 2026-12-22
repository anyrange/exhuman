// Lists and conversions that more than one command reports.
import {Color} from 'three'
import {hex, irisSwatch} from '../automation/eye-names.ts'
import {accents} from '../portrait/accents.ts'
import {appearanceControls} from '../portrait/complexion.ts'
import {irisColors} from '../portrait/eye-atlas.ts'
import type {CreatorEyeMaterial} from '../types/portrait.ts'
import type {CreatorEyePair} from '../types/state.ts'

/** The Lips controls: the base lip look and its two shading accents (default 0). */
export const lipControls = [
  ...appearanceControls,
  ...accents.map(c => ({...c, type: 'range', min: 0, max: 100, step: 1, default: 0})),
].filter(c => c.group === 'Lips')

/** A Creator eye preset in words: its iris colours from the installed chart and a colour name. */
export async function eyeSwatch(entry: CreatorEyePair) {
  const iris = entry.EyeLeft.Iris as CreatorEyeMaterial['Iris']
  const {primary, secondary} = (await irisColors(iris)) as Record<'primary' | 'secondary', [number, number, number]>
  return {
    ...irisSwatch(primary, secondary, iris.ColorBlend, iris.BlendMethod),
    primary: hex(primary),
    secondary: hex(secondary),
  }
}

/** #rrggbb (sRGB) → linear [r,g,b,1], the format Creator makeup and lash dye use. */
export const linearColor = (color: string): number[] => [...new Color(color).toArray(), 1]

/** linear [r,g,b(,a)] → #rrggbb (sRGB). */
export const hexColor = ([r = 0, g = 0, b = 0]: readonly number[]): string => '#' + new Color(r, g, b).getHexString()
