import {describe, expect, it} from 'vite-plus/test'
import {findCommand, foldInput, unknownKeys} from '../src/index.ts'

const command = (name: string) => findCommand(name)!

describe('foldInput', () => {
  it('puts bare controls where key=value arguments go', () => {
    expect(foldInput(command('body.set'), {height: 178, pin: ['waist']})).toEqual({
      values: {height: 178},
      pin: ['waist'],
    })
    expect(foldInput(command('body.set'), {values: {height: 170}, waist: 70})).toEqual({
      values: {height: 170, waist: 70},
    })
  })

  it('splits a written list of names and leaves the rest alone', () => {
    expect(foldInput(command('render.sheet'), {views: 'front, left'})).toEqual({views: ['front', 'left']})
    expect(foldInput(command('clothing.add'), {garment: 'boots', oops: 1})).toEqual({garment: 'boots', oops: 1})
    expect(foldInput(command('body.set'), {values: 3, waist: 70})).toEqual({values: 3, waist: 70})
  })
})

it('names the arguments a command does not have', () => {
  expect(unknownKeys(command('clothing.add'), {garment: 'boots', colour: '#000000'})).toEqual(['colour'])
  expect(unknownKeys(command('body.set'), {height: 178})).toEqual([])
})
