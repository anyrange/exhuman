import {describe, expect, it} from '@effect/vitest'
import {presetOf, PRESETS, withPreset} from './presets'

const preset = (id: Parameters<typeof presetOf>[0]) => {
  const found = presetOf(id)
  if (found === undefined) throw new Error(`no preset ${id}`)
  return found
}

describe('presets of a chat', () => {
  it('fill an empty message, or one that another preset filled', () => {
    expect(withPreset('', preset('older'))).toBe(preset('older').text)
    expect(withPreset(preset('older').text, preset('portrait'))).toBe(preset('portrait').text)
    expect(withPreset(preset('older').text, preset('recreate'))).toBe('')
  })

  it('keep what the person wrote', () => {
    expect(withPreset('no glasses', preset('recreate'))).toBe('no glasses')
    expect(withPreset('no glasses', preset('outfit'))).toBe(`no glasses\n\n${preset('outfit').text}`)
  })

  it('that need no photos can be sent as they are', () => {
    for (const {photos, text} of PRESETS) expect(photos !== undefined || text !== '').toBe(true)
  })
})
