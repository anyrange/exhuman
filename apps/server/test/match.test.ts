import {describe, expect, it} from 'vite-plus/test'
import {parsePicture, picturesOf} from '../src/match/index.ts'

const input = {rounds: 3} as const

describe('parsePicture', () => {
  it('takes a part of a picture as fractions', () => {
    expect(parsePicture('a/sheet.png')).toEqual({path: 'a/sheet.png'})
    expect(parsePicture('sheet.png@0.25,0,0.25,1')).toEqual({path: 'sheet.png', area: [0.25, 0, 0.25, 1]})
    expect(parsePicture('me@home/a.png')).toEqual({path: 'me@home/a.png'})
  })
  it('refuses a part that leaves the picture', () => {
    expect(parsePicture('sheet.png@0.9,0,0.25,1')).toEqual({bad: '0.9,0,0.25,1'})
    expect(parsePicture('sheet.png@0,0,0,1')).toEqual({bad: '0,0,0,1'})
  })
})

describe('picturesOf', () => {
  it('keeps what the caller says about each picture', () => {
    expect(picturesOf({...input, reference: 'sheet.png', face: 'face.png', left: 'sheet.png@0.5,0,0.25,1'})).toEqual([
      {path: 'sheet.png', view: undefined, area: undefined},
      {path: 'sheet.png', view: 'left', area: [0.5, 0, 0.25, 1]},
      {path: 'face.png', view: 'face', area: undefined},
    ])
  })
  it('prefers --area for the reference', () => {
    expect(picturesOf({...input, reference: 'a.png', view: 'back', area: [0, 0, 0.5, 1]})).toEqual([
      {path: 'a.png', view: 'back', area: [0, 0, 0.5, 1]},
    ])
  })
  it('names the part it cannot read', () => {
    expect(picturesOf({...input, front: 'a.png@0,0,2,1'})).toEqual({bad: '0,0,2,1'})
  })
})
