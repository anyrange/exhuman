import {expect, it} from 'vite-plus/test'
import {readableJson} from '../src/json.ts'

it('writes one row per line and stays the same JSON', () => {
  const value = {
    controls: [
      {key: 'waist', min: 1, max: 2},
      {key: 'hip', min: 1, max: 2, label: 'x'.repeat(220)},
    ],
    at: [1, 2, 3],
    none: [],
    gone: undefined,
    text: 'x'.repeat(300),
  }
  const text = readableJson(value)
  expect(JSON.parse(text)).toEqual(JSON.parse(JSON.stringify(value)))
  expect(text).toContain('\n    {"key":"waist","min":1,"max":2},\n')
  expect(text).toContain('  "at": [1,2,3],')
  expect(readableJson(undefined)).toBe('null')
})
