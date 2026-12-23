import {useAtomSet} from '@effect/atom-react'
import * as Cause from 'effect/Cause'
import * as Exit from 'effect/Exit'
import {useState, type ClipboardEvent, type DragEvent} from 'react'
import {errorMessage} from '~/rpc/errors'
import {keepPictureAtom, type DraftPicture} from '~/state/agents'
import {MAX_PICTURES} from './pictureSize'

type Change = (pictures: ReadonlyArray<DraftPicture>) => ReadonlyArray<DraftPicture>

let ids = 0

const filesOf = (data: DataTransfer) =>
  [...data.files].filter(file => file.type.startsWith('image/') || file.type === '')

/** The paths of pictures, once each is with the daemon. */
export const pathsOf = (pictures: ReadonlyArray<DraftPicture>) => pictures.flatMap(({path}) => path ?? [])

export const isArriving = (pictures: ReadonlyArray<DraftPicture>) =>
  pictures.some(({path, problem}) => path === undefined && problem === undefined)

/**
 * Takes pictures by drop, paste and picker, and hands each to the daemon at once, so that sending does
 * not wait. `onChange` changes the draft they belong to, which may outlive the component.
 */
export function usePictures(pictures: ReadonlyArray<DraftPicture>, onChange: (change: Change) => void) {
  const keep = useAtomSet(keepPictureAtom)
  const [over, setOver] = useState(false)
  const [refused, setRefused] = useState<string | undefined>(undefined)

  const add = (files: ReadonlyArray<File>) => {
    const free = MAX_PICTURES - pictures.length
    setRefused(files.length > free ? `At most ${MAX_PICTURES} pictures. The others were left out.` : undefined)
    for (const file of files.slice(0, free)) {
      const id = (ids += 1)
      onChange(all => [...all, {id, name: file.name || 'Pasted picture'}])
      keep({
        file,
        onEnd: exit => {
          const outcome = Exit.isSuccess(exit) ? {path: exit.value} : {problem: messageOf(Cause.squash(exit.cause))}
          onChange(all => all.map(one => (one.id === id ? {...one, ...outcome} : one)))
        },
      })
    }
  }

  return {
    add,
    over,
    refused,
    remove: (id: number) => {
      setRefused(undefined)
      onChange(all => all.filter(one => one.id !== id))
    },
    /** For the element that pictures can be dropped on. */
    target: {
      onDragOver: (event: DragEvent) => {
        if (!event.dataTransfer.types.includes('Files')) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'copy'
        setOver(true)
      },
      onDragLeave: (event: DragEvent) => {
        if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) setOver(false)
      },
      onDrop: (event: DragEvent) => {
        if (!event.dataTransfer.types.includes('Files')) return
        event.preventDefault()
        setOver(false)
        const files = filesOf(event.dataTransfer)
        if (files.length === 0) setRefused('Only pictures can be dropped here.')
        else add(files)
      },
      onPaste: (event: ClipboardEvent) => {
        const files = filesOf(event.clipboardData)
        if (files.length === 0) return
        event.preventDefault()
        add(files)
      },
    },
  }
}

const messageOf = (error: unknown) => (error instanceof Error ? errorMessage(error) : String(error))

export type PictureIntake = ReturnType<typeof usePictures>
