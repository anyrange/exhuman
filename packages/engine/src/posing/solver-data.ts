// Tables are installed separately.
import tables from '../epic/tables.ts'
import type {SolverData} from '../types/posing.ts'
export const {drivers, twists, count, packed} = tables['posing/solver-data.js'] as SolverData
