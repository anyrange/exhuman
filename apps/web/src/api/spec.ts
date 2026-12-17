// Typed command names and inputs, derived from the daemon's own command spec
// (apps/server/src/commands/*). Type-only imports: nothing from the daemon is
// bundled into the UI, but renaming a command or changing its input schema
// breaks `vp run typecheck` here instead of failing at runtime.
import type {z} from 'zod'
import type {bodyCommands} from '../../../server/src/commands/body.ts'
import type {clothingCommands} from '../../../server/src/commands/clothing.ts'
import type {faceCommands} from '../../../server/src/commands/face.ts'
import type {hairCommands} from '../../../server/src/commands/hair.ts'
import type {metaCommands} from '../../../server/src/commands/meta.ts'
import type {outputCommands} from '../../../server/src/commands/output.ts'
import type {poseCommands} from '../../../server/src/commands/pose.ts'
import type {sceneCommands} from '../../../server/src/commands/scene.ts'
import type {sessionCommands} from '../../../server/src/commands/session.ts'
import type {stateCommands} from '../../../server/src/commands/state.ts'

type Defs =
  | (typeof bodyCommands)[number]
  | (typeof clothingCommands)[number]
  | (typeof faceCommands)[number]
  | (typeof hairCommands)[number]
  | (typeof metaCommands)[number]
  | (typeof outputCommands)[number]
  | (typeof poseCommands)[number]
  | (typeof sceneCommands)[number]
  | (typeof sessionCommands)[number]
  | (typeof stateCommands)[number]

export type CommandName = Defs['name']
type Def<N extends CommandName> = Extract<Defs, {name: N}>

/** What the caller may send (defaults optional), straight from the zod schema. */
export type CommandInput<N extends CommandName> = z.input<Def<N>['input']>
/** What the command returns (many outputs are deliberately loose: z.any()). */
export type CommandOutput<N extends CommandName> = z.output<Def<N>['output']>

/** Added by the daemon to every journaled command's result. */
export interface ChangeSummary {
  changed: string[]
  revision: number
  diff: {path: string; from: unknown; to: unknown}[]
  coalesced?: boolean
}
