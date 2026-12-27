// Every clip a character can play: the installed ones, ours, and those its project made.
import type {ClipRecipe, ImportedClip} from '@exhuman/contracts'
import type {EpicEngine} from '../types/engine.ts'
import type {PlayableClip} from '../types/motion.ts'
import type {EditorState} from '../types/state.ts'
import {clips, loadClip} from './clip.ts'
import {importedClip} from './external.ts'
import {madeClip} from './made.ts'
import {recipes} from './recipes.ts'

type Owner = Pick<EditorState, 'animations' | 'motions'> | undefined

export interface ClipEntry {
  id: string
  seconds: number
  source: 'installed' | 'exhuman' | 'project'
  loop: boolean
  about?: string
  recipe?: ClipRecipe
  /** What a project keeps of a clip from a file. */
  motion?: ImportedClip
}

/** The clips by name, the project's own last. */
export function clipEntries(s: Owner): ClipEntry[] {
  const made = (all: Record<string, ClipRecipe>, source: ClipEntry['source']) =>
    Object.entries(all).map(([id, recipe]) => ({
      id,
      seconds: recipe.seconds,
      source,
      loop: recipe.loop,
      ...(recipe.about ? {about: recipe.about} : {}),
      recipe,
    }))
  return [
    ...Object.entries(clips as Record<string, {length: number}>).map(([id, {length}]) => ({
      id,
      seconds: length,
      source: 'installed' as const,
      loop: false,
    })),
    ...made(recipes, 'exhuman'),
    ...made(s?.animations ?? {}, 'project'),
    ...Object.entries(s?.motions ?? {}).map(([id, motion]) => ({
      id,
      seconds: Math.round(motion.seconds * 100) / 100,
      source: 'project' as const,
      loop: !!motion.loop,
      about: 'from ' + motion.from,
      motion,
    })),
  ]
}

/** One clip by name, in any case. */
export const findEntry = (s: Owner, name: string): ClipEntry | undefined => {
  const all = clipEntries(s)
  return all.find(({id}) => id === name) ?? all.find(({id}) => id.toLowerCase() === name.toLowerCase())
}

export function knownEntry(s: Owner, name: string): ClipEntry {
  const entry = findEntry(s, name)
  if (!entry)
    throw Error(
      'Unknown clip "' +
        name +
        '". Valid: ' +
        clipEntries(s)
          .map(({id}) => id)
          .join(', ') +
        '. Make one with animation.make, or take one from a file with animation.import.',
    )
  return entry
}

export async function openClip(s: EditorState, name: string, root: EpicEngine): Promise<PlayableClip> {
  const {id, recipe, motion} = knownEntry(s, name)
  if (motion) return importedClip(id, motion)
  return recipe ? madeClip(id, recipe, s, root) : loadClip(id)
}

export const findClips = (s: EditorState, names: readonly string[], root: EpicEngine): Promise<PlayableClip[]> =>
  Promise.all([...new Set(names.map(name => knownEntry(s, name).id))].map(id => openClip(s, id, root)))
