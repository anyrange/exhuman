import {describe, expect, it} from '@effect/vitest'
import type {LookParams} from '@exhuman/contracts'
import {foundationColor, isShadeColor} from './foundation'
import {
  currentEyePreset,
  currentFinish,
  findLook,
  groupLook,
  isWorn,
  lookControls,
  lookDefaults,
  lookEdit,
  lookValues,
  revertLook,
  unevenEyes,
  wasEdited,
  type LookControl,
} from './model'

const TONE = '#d9a98c'

const makeParams = ({
  tone = TONE,
  shade = 0,
  color,
  warmth = 0,
  iris = '#6b4a2c',
  finish = null,
  rightPreset = 4,
  rightPupil = 40,
}: {
  readonly tone?: string
  readonly shade?: number
  readonly color?: string
  readonly warmth?: number
  readonly iris?: string
  readonly finish?: string | null
  readonly rightPreset?: number | null
  readonly rightPupil?: number
} = {}): LookParams => ({
  skin: {
    tone,
    tones: [TONE, '#653b29'],
    finishes: ['Natural', 'Dewy'],
    finish,
    library: 'procedural',
    libraries: {procedural: 'Procedural'},
    groups: [
      {
        name: 'Pigment',
        controls: [
          {
            key: 'skinWarmth',
            label: 'Warmth',
            min: -100,
            max: 100,
            step: 1,
            unit: '%',
            default: 0,
            value: warmth,
          },
          {key: 'skinOlive', label: 'Olive', min: -100, max: 100, step: 1, unit: '%', default: 0, value: 0},
        ],
      },
    ],
  },
  eyes: {
    source: 'creator',
    presets: 12,
    preset: {left: 4, right: rightPreset},
    sides: {left: {eyeColor: iris, eyePupil: 40}, right: {eyeColor: iris, eyePupil: rightPupil}},
    fields: [
      {key: 'eyeColor', label: 'Iris color', type: 'color', min: 0, max: 100, default: '#6b4a2c', value: iris},
      {key: 'eyePupil', label: 'Pupil size', type: 'range', min: 0, max: 100, default: 45, value: 40},
      {key: 'eyeSeed', label: 'Pattern seed', type: 'range', min: 0, max: 99999, default: 0, value: 0},
    ],
  },
  makeup: {
    types: {Eyes: ['None', 'Wing'], Blush: ['None'], Lips: ['None', 'Natural']},
    layers: {
      Foundation: {
        bApplyFoundation: false,
        PresetIndex: shade,
        Color: color ?? (shade < 0 ? '#123456' : foundationColor(tone, shade)),
        Intensity: 0.5,
        Roughness: 0.65,
        Concealer: 0.5,
      },
      Eyes: {
        Type: 'None',
        Edge: 0.5,
        SecondaryStrength: 1,
        PrimaryColor: '#4d2212',
        SecondaryColor: '#000000',
        Roughness: 0.75,
        Opacity: 0.85,
        Metalness: 0,
      },
      Blush: {Type: 'None', Color: '#8a2430', Intensity: 0.4, Roughness: 0.6},
      Lips: {Type: 'Natural', Color: '#86201d', Roughness: 0.25, Opacity: 0.7, Metalness: 0.2},
    },
  },
})

const find = (controls: ReadonlyArray<LookControl>, id: string) => {
  const found = controls.find(control => control.id === id)
  if (found === undefined) throw new Error(`missing ${id}`)
  return found
}
const groupOf = (params: LookParams, id: string) => {
  const found = groupLook(lookControls(params)).find(group => group.id === id)
  if (found === undefined) throw new Error(`missing ${id}`)
  return found
}
const baseline = lookValues(makeParams())

describe('look controls', () => {
  const controls = lookControls(makeParams())

  it('picks the control that fits each reported value', () => {
    const tagOf = (id: string) => find(controls, id)._tag
    expect(tagOf('skin:tone')).toBe('Color')
    expect(tagOf('skin:skinWarmth')).toBe('Range')
    expect(tagOf('eyes:eyeColor')).toBe('Color')
    expect(tagOf('eyes:eyeSeed')).toBe('Seed')
    expect(tagOf('makeup:Foundation.bApplyFoundation')).toBe('Toggle')
    expect(tagOf('makeup:Foundation.PresetIndex')).toBe('Shade')
    expect(tagOf('makeup:Lips.Type')).toBe('Choice')
    expect(tagOf('makeup:Lips.Opacity')).toBe('Range')
  })

  it('copes with sections the daemon left out', () => {
    expect(lookControls({})).toEqual([])
    expect(lookValues({})).toEqual({})
  })

  it('tracks the surface and the eye source next to the controls', () => {
    expect(baseline).toMatchObject({'skin:library': 'procedural', 'eyes:source': 'creator'})
  })

  it('searches across tabs', () => {
    expect(findLook(controls, 'makeup color').map(group => group.id)).toEqual([
      'makeup:Foundation',
      'makeup:Eyes',
      'makeup:Blush',
      'makeup:Lips',
    ])
    expect(findLook(controls, 'pupil').map(group => group.id)).toEqual(['eyes:Procedural eyes'])
  })

  it('tells a worn makeup layer from one that is off', () => {
    expect(isWorn(groupOf(makeParams(), 'makeup:Lips'))).toBe(true)
    expect(isWorn(groupOf(makeParams(), 'makeup:Blush'))).toBe(false)
    expect(isWorn(groupOf(makeParams(), 'makeup:Foundation'))).toBe(false)
  })
})

describe('look edits', () => {
  it('goes through the command that owns the control', () => {
    expect(lookEdit({_tag: 'Tone'}, '#112233')).toEqual({
      name: 'skin.set',
      input: {tone: '#112233'},
    })
    expect(lookEdit({_tag: 'Eyes', key: 'eyeColor'}, '#112233')).toEqual({
      name: 'eyes.set',
      input: {values: {eyeColor: '#112233'}},
    })
    expect(lookEdit({_tag: 'Makeup', layer: 'Lips', key: 'Type'}, 'None')).toEqual({
      name: 'makeup.set',
      input: {layer: 'Lips', values: {Type: 'None'}},
    })
  })
})

describe('putting values back', () => {
  it('sends only what moved, as one command', () => {
    const {controls} = groupOf(makeParams({warmth: 40}), 'skin:Pigment')
    expect(revertLook(controls, baseline)).toEqual({
      name: 'skin.set',
      input: {values: {skinWarmth: 0}},
    })
    expect(revertLook(groupOf(makeParams(), 'skin:Pigment').controls, baseline)).toBeUndefined()
    expect(revertLook(controls, undefined)).toBeUndefined()
  })

  it('puts eye colors back as text and the skin tone through its own input', () => {
    expect(revertLook(groupOf(makeParams({iris: '#000000'}), 'eyes:Procedural eyes').controls, baseline)).toEqual({
      name: 'eyes.set',
      input: {values: {eyeColor: '#6b4a2c'}},
    })
    const tone = find(lookControls(makeParams({tone: '#653b29'})), 'skin:tone')
    expect(revertLook([tone], baseline)).toEqual({name: 'skin.set', input: {tone: TONE}})
  })

  it('does not call the foundation edited when only the skin tone moved its color', () => {
    const {controls} = groupOf(makeParams({tone: '#653b29'}), 'makeup:Foundation')
    expect(controls.filter(control => wasEdited(control, baseline))).toEqual([])
    expect(revertLook(controls, baseline)).toBeUndefined()
  })

  it('puts a custom foundation color back through the shade', () => {
    const {controls} = groupOf(makeParams({color: '#aa7755'}), 'makeup:Foundation')
    expect(find(controls, 'makeup:Foundation.PresetIndex')).toMatchObject({overridden: true})
    expect(revertLook(controls, baseline)).toEqual({
      name: 'makeup.set',
      input: {layer: 'Foundation', values: {PresetIndex: 0}},
    })
  })

  it('restores a color that was custom from the start after the shade, which would replace it', () => {
    const custom = lookValues(makeParams({shade: -1}))
    const {controls} = groupOf(makeParams({shade: 3, color: '#aa7755'}), 'makeup:Foundation')
    expect(revertLook(controls, custom)).toEqual({
      name: 'run',
      input: {
        commands: [
          {command: 'makeup.set', input: {layer: 'Foundation', values: {PresetIndex: -1}}},
          {command: 'makeup.set', input: {layer: 'Foundation', values: {Color: '#123456'}}},
        ],
      },
    })
  })
})

describe('foundation shades', () => {
  it('matches a shade the engine computed', () => {
    expect(foundationColor('#e7bbaa', 0)).toBe('#fabfa7')
  })

  it('recognizes a shade color within rounding, and nothing else', () => {
    expect(isShadeColor('#fabea8', '#e7bbaa', 0)).toBe(true)
    expect(isShadeColor('#f0bea8', '#e7bbaa', 0)).toBe(false)
    expect(isShadeColor('#fabfa7', '#e7bbaa', -1)).toBe(false)
  })

  it('handles a gray tone, which has no hue to scale', () => {
    expect(foundationColor('#808080', 9)).toMatch(/^#[0-9a-f]{6}$/)
  })
})

describe('presets named by history', () => {
  const step = (command: string, input: unknown, changed: ReadonlyArray<string>) => ({
    command,
    input,
    changed,
  })
  const dewy = step('skin.set', {finish: 'Dewy'}, ['look.skinControls.skinOil'])

  it('finds the finish through a tone change and marks it adjusted after a tweak', () => {
    const tone = step('skin.set', {tone: 3}, ['look.skin'])
    const tweak = step('skin.set', {values: {skinOil: 4}}, ['look.skinControls.skinOil'])
    const skin = (finish: string | null) => {
      const params = makeParams({finish}).skin
      if (params === undefined) throw new Error('missing skin')
      return params
    }
    expect(currentFinish(skin('Dewy'), [])).toEqual({id: 'Dewy', adjusted: false})
    expect(currentFinish(skin(null), [tone, tweak, dewy])).toEqual({id: 'Dewy', adjusted: true})
    expect(currentFinish(skin(null), [])).toBeUndefined()
  })

  it('names an eye preset only when both eyes show it', () => {
    const {eyes} = makeParams()
    const {eyes: odd} = makeParams({rightPreset: 2, rightPupil: 70})
    if (eyes === undefined || odd === undefined) throw new Error('missing eyes')
    expect(currentEyePreset(eyes)).toEqual({id: 4, adjusted: false})
    expect(currentEyePreset(odd)).toBeUndefined()
    expect(unevenEyes(eyes)).toEqual([])
    expect(unevenEyes(odd)).toEqual(['pupil size'])
  })

  it('goes back to the defaults of the engine where it has some', () => {
    expect(lookDefaults(makeParams({warmth: 40}))).toMatchObject({'skin:skinWarmth': 0, 'eyes:eyePupil': 45})
  })
})
