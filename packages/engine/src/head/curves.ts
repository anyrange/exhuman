// Lines of the face by the vertices of the head they run along, from the installed character data.
import epicTables from '../epic/tables.ts'

interface MeshCurve {
  readonly name: string
  readonly indices: ReadonlyArray<number>
}

let curves: Map<string, ReadonlyArray<number>> | undefined

export function meshCurve(name: string): ReadonlyArray<number> {
  curves ??= new Map(
    (epicTables as unknown as Record<string, {customFaceCurves: ReadonlyArray<MeshCurve>}>)[
      'conform/custom/curves.js'
    ]!.customFaceCurves.map(c => [c.name, c.indices]),
  )
  const ids = curves.get(name)
  if (!ids) throw Error(`The head model has no curve ${name}.`)
  return ids
}
