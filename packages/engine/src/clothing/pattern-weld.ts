import type {PatternLayout} from '../types/garments.ts'

// Each pattern keeps its UV seams for rendering. Sewn vertices share a
// single particle in the solver, including where multiple seams meet.
export function weld(pattern: Pick<PatternLayout, 'positions' | 'seams'>) {
  const parent = Int32Array.from({length: pattern.positions.length / 3}, (_, i) => i)
  function root(i: number) {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]]
    return i
  }
  for (const [a, b, s] of pattern.seams) if (s?.strength !== 0) parent[root(a)] = root(b)
  const ids = new Map<number, number>(),
    groups: number[][] = []
  const map = parent.map((_, i) => {
    const r = root(i)
    if (!ids.has(r)) ids.set(r, groups.push([]) - 1)
    const id = ids.get(r)!
    groups[id].push(i)
    return id
  })
  return {map, groups}
}
