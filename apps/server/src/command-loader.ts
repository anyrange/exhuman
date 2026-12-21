// Resolves one CLI command by loading only its command group module instead of
// the entire registry. Falls back to registry.ts so any new prefix still works.
import type {AnyCommand} from './spec.ts'

type GroupLoader = () => Promise<readonly AnyCommand[]>

const groups = {
  meta: async () => (await import('./commands/meta.ts')).metaCommands as AnyCommand[],
  session: async () => (await import('./commands/session.ts')).sessionCommands as AnyCommand[],
  state: async () => (await import('./commands/state.ts')).stateCommands as AnyCommand[],
  body: async () => (await import('./commands/body.ts')).bodyCommands as AnyCommand[],
  face: async () => (await import('./commands/face.ts')).faceCommands as AnyCommand[],
  hair: async () => (await import('./commands/hair.ts')).hairCommands as AnyCommand[],
  clothing: async () => (await import('./commands/clothing.ts')).clothingCommands as AnyCommand[],
  pose: async () => (await import('./commands/pose.ts')).poseCommands as AnyCommand[],
  scene: async () => (await import('./commands/scene.ts')).sceneCommands as AnyCommand[],
  output: async () => (await import('./commands/output.ts')).outputCommands as AnyCommand[],
} satisfies Record<string, GroupLoader>

export const COMMAND_PREFIX_GROUPS: Readonly<Record<string, keyof typeof groups>> = {
  guide: 'meta',
  describe: 'meta',
  setup: 'meta',
  doctor: 'meta',
  daemon: 'meta',
  ui: 'meta',
  session: 'session',
  undo: 'session',
  redo: 'session',
  history: 'session',
  snapshot: 'session',
  run: 'session',
  state: 'state',
  catalog: 'state',
  body: 'body',
  face: 'face',
  look: 'face',
  eyes: 'face',
  skin: 'face',
  lips: 'face',
  makeup: 'face',
  hair: 'hair',
  brows: 'hair',
  stubble: 'hair',
  lashes: 'hair',
  clothing: 'clothing',
  pose: 'pose',
  hands: 'pose',
  feet: 'pose',
  animation: 'pose',
  scene: 'scene',
  render: 'output',
  export: 'output',
}

/** Load one command definition, supporting both dotted (`daemon.status`) and spaced (`daemon status`) forms. */
export async function loadCommand(
  first: string,
  second?: string,
): Promise<{def: AnyCommand; consumedSecond: boolean} | undefined> {
  const prefix = first.split('.', 1)[0] ?? ''
  const group = COMMAND_PREFIX_GROUPS[prefix]
  if (group && Object.hasOwn(COMMAND_PREFIX_GROUPS, prefix)) {
    const list = await groups[group]()
    const exact = list.find(c => c.name === first)
    if (exact) return {def: exact, consumedSecond: false}
    if (second) {
      const dotted = `${first}.${second}`
      const matched = list.find(c => c.name === dotted)
      if (matched) return {def: matched, consumedSecond: true}
    }
    return undefined
  }
  const {commandMap} = await import('./registry.ts')
  const exact = commandMap.get(first)
  if (exact) return {def: exact, consumedSecond: false}
  if (second) {
    const matched = commandMap.get(`${first}.${second}`)
    if (matched) return {def: matched, consumedSecond: true}
  }
  return undefined
}
