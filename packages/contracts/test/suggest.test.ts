import {describe, expect, it} from 'vite-plus/test'
import {allCommands, closestNames} from '../src/index.ts'

const names = allCommands.map(command => command.name)

describe('closestNames', () => {
  it.each([
    ['save', 'session.save'],
    ['body.get', 'body.params'],
    ['pose.get', 'pose.params'],
    ['hair.colour', 'hair.color'],
    ['clothing.ad', 'clothing.add'],
    ['accessories.add', 'clothing.add'],
    ['screenshot', 'render'],
    ['rendr', 'render'],
  ])('finds what %s meant', (typed, meant) => {
    expect(closestNames(typed, names)).toContain(meant)
  })

  it('stays silent when nothing is close', () => {
    expect(closestNames('xyzzy', names)).toEqual([])
    expect(closestNames('', names)).toEqual([])
  })

  it('reads the words of a key', () => {
    expect(closestNames('noseWidht', ['noseWidth', 'jawWidth', 'eyeSize'])[0]).toBe('noseWidth')
    expect(closestNames('nostril width', ['nostrilSpan', 'noseWidth', 'eyeSize'])).toEqual(
      expect.arrayContaining(['nostrilSpan', 'noseWidth']),
    )
  })
})
