import {NAMED_VIEWS} from '@exhuman/contracts'
import {expect, it} from 'vite-plus/test'
import {NAMED} from '../src/commands/output.ts'

it('the render command and the web UI know the same named views', () => {
  expect(NAMED).toEqual(NAMED_VIEWS)
  expect(NAMED['face-back']).toEqual({view: 'back', crop: 'head'})
})
