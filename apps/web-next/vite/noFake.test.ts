import {join} from 'node:path'
import {describe, expect, it} from '@effect/vitest'
import {fakeModulesIn} from './noFake'

const src = (...parts: Array<string>) => join('/work', 'apps', 'web-next', 'src', ...parts)

describe('the production build check', () => {
  it('finds a module of the fake daemon in any chunk', () => {
    expect(
      fakeModulesIn({
        'main.js': {type: 'chunk', fileName: 'assets/main.js', moduleIds: [src('main.tsx'), src('rpc', 'config.ts')]},
        'layer.js': {type: 'chunk', fileName: 'assets/layer.js', moduleIds: [src('fake', 'layer.ts')]},
        'font.woff2': {type: 'asset', fileName: 'assets/font.woff2'},
      }),
    ).toEqual([`assets/layer.js (${src('fake', 'layer.ts')})`])
  })

  it('passes a bundle without it', () => {
    expect(
      fakeModulesIn({'main.js': {type: 'chunk', fileName: 'assets/main.js', moduleIds: [src('main.tsx')]}}),
    ).toEqual([])
  })
})
