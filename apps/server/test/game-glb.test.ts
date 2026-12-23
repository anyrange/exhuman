import {describe, expect, it} from 'vite-plus/test'
import {checkGameGlb, type GameExpectation} from '../src/game-glb.ts'
import {gameGlb, type SyntheticGame} from './support/gameGlb.ts'

const expected: GameExpectation = {bones: 'godot', twistBones: false, expressions: true, resolution: 512}
const codes = (options: SyntheticGame, expectation: Partial<GameExpectation> = {}) =>
  checkGameGlb(gameGlb(options), {...expected, ...expectation}).problems.map(
    ({severity, code}) => `${severity} ${code}`,
  )

describe('checkGameGlb', () => {
  it('describes a sound file and finds nothing wrong', () => {
    const report = checkGameGlb(gameGlb(), expected)
    expect(report.problems).toEqual([])
    expect(report.height).toBe(1.8)
    expect(report.expressions).toEqual(['jawOpen'])
    expect(report.materials).toEqual([{name: 'Fitted body', alpha: 'OPAQUE', textures: {baseColor: '1024x512'}}])
    expect(report.counts).toEqual({
      triangles: 12,
      vertices: 8,
      bones: 52,
      meshes: 1,
      materials: 1,
      textures: 1,
      textureBytes: 32,
    })
  })

  it('finds skin weights that do not add up to one', () => {
    expect(codes({weights: [0.75, 0.2, 0, 0]})).toEqual(['error weights'])
    expect(codes({weights: [1.5, -0.5, 0, 0]})).toEqual(['error weights'])
  })

  it('finds a wrong skeleton', () => {
    expect(codes({bones: 51})).toEqual(['error bone_count'])
    expect(codes({}, {twistBones: true})).toEqual(['error bone_count'])
    expect(codes({bones: 60}, {twistBones: true})).toEqual([])
    expect(codes({}, {bones: 'ue5'})).toEqual(['error bone_names'])
    expect(codes({edit: ({nodes}) => (nodes[1]!.translation = [0, 1.7, 0])})).toEqual(['error bind_pose'])
    expect(codes({edit: ({nodes}) => delete nodes.at(-1)!.skin})).toEqual(['error unskinned_mesh'])
  })

  it('finds a wrong unit and a wrong up axis', () => {
    expect(codes({scale: 100})).toContain('error height')
    expect(codes({zUp: true})).toContain('error up_axis')
  })

  it('reports the lift and the skin left out, and a character that does not stand on the ground', () => {
    const edit: SyntheticGame['edit'] = ({nodes}) => (nodes[0]!.extras = {exhuman: {lift: 0.02471, hiddenSkin: 40}})
    expect(checkGameGlb(gameGlb({edit}), expected)).toMatchObject({lift: 0.0247, hiddenSkin: 40})
    expect(checkGameGlb(gameGlb(), expected)).toMatchObject({lift: 0, hiddenSkin: 0})
    expect(codes({ground: -0.03})).toEqual(['warning ground'])
  })

  it('finds missing and oversized textures', () => {
    expect(codes({edit: ({images}) => delete images[0]!.bufferView})).toContain('error missing_texture')
    expect(codes({texture: {width: 1024, height: 1024}})).toEqual(['warning texture_size'])
  })

  it('misses the expressions only when they were asked for', () => {
    const without: SyntheticGame = {edit: ({meshes}) => delete meshes[0]!.extras}
    expect(codes(without)).toEqual(['error no_expressions'])
    expect(codes(without, {expressions: false})).toEqual([])
  })
})
