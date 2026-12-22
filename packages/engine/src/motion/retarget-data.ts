// Tables are installed separately.
import tables from '../epic/tables.ts'
import type {RetargetProfile} from '../types/motion.ts'
export const {packageHashes, profile}: {packageHashes: Record<string, string>; profile: RetargetProfile} =
  tables['motion/retarget-data.js']
