import {describe, expect, it} from 'vite-plus/test'
import {enginePageEntry} from '../src/daemon/session.ts'

describe('enginePageEntry', () => {
  it('defaults to editor.html when EXH_ENGINE_HOST is unset or falsy', () => {
    expect(enginePageEntry({})).toBe('editor.html')
    expect(enginePageEntry({EXH_ENGINE_HOST: ''})).toBe('editor.html')
    expect(enginePageEntry({EXH_ENGINE_HOST: '0'})).toBe('editor.html')
    expect(enginePageEntry({EXH_ENGINE_HOST: 'false'})).toBe('editor.html')
  })

  it('selects shell-free index.html when EXH_ENGINE_HOST is enabled', () => {
    expect(enginePageEntry({EXH_ENGINE_HOST: '1'})).toBe('index.html')
    expect(enginePageEntry({EXH_ENGINE_HOST: 'true'})).toBe('index.html')
  })
})
