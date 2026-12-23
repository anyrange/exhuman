import {useAtomValue} from '@effect/atom-react'
import {AsyncResult} from 'effect/reactivity'
import {ChevronLeft, ChevronRight, ImageOff, ZoomIn, ZoomOut} from 'lucide-react'
import {useEffect, useRef, useState} from 'react'
import {Button} from '~/components/ui/button'
import {Dialog, DialogContent, DialogDescription, DialogTitle} from '~/components/ui/dialog'
import {cn} from '~/lib/utils'
import {fileUrlAtom, previewOf} from '~/state/agents'

export interface Shown {
  readonly path: string
  /** What it is, for someone who cannot see it and under it when it is large. */
  readonly name: string
}

/** True from the first time it is near the screen: a long conversation holds many large renders. */
function useSeen() {
  const ref = useRef<HTMLSpanElement>(null)
  const [seen, setSeen] = useState(false)
  useEffect(() => {
    const element = ref.current
    if (element === null || seen) return
    const observer = new IntersectionObserver(
      entries => {
        if (entries.some(entry => entry.isIntersecting)) setSeen(true)
      },
      {rootMargin: '300px'},
    )
    observer.observe(element)
    return () => observer.disconnect()
  }, [seen])
  return {ref, seen}
}

function FileImage({path, name, className}: Shown & {readonly className: string}) {
  const url = useAtomValue(fileUrlAtom(path))
  if (AsyncResult.isSuccess(url)) return <img src={url.value} alt={name} className={className} />
  if (AsyncResult.isFailure(url))
    return (
      <span className="flex min-h-12 w-full items-center justify-center gap-1.5 p-2 text-2xs text-muted-foreground">
        <ImageOff className="size-3 shrink-0" /> No longer there
      </span>
    )
  return <span aria-hidden className="block min-h-24 w-full animate-pulse bg-muted" />
}

function PictureImage({path, name, className}: Shown & {readonly className: string}) {
  const preview = previewOf(path)
  return preview === undefined ? (
    <FileImage path={path} name={name} className={className} />
  ) : (
    <img src={preview} alt={name} className={className} />
  )
}

function Viewer({
  pictures,
  at,
  onAt,
}: {
  readonly pictures: ReadonlyArray<Shown>
  readonly at: number | undefined
  readonly onAt: (at: number | undefined) => void
}) {
  const [actual, setActual] = useState(false)
  // The last one stays while the dialog fades out.
  const [last, setLast] = useState(0)
  if (at !== undefined && at !== last) setLast(at)
  const picture = pictures[at ?? last]
  const several = pictures.length > 1
  const move = (by: number) => {
    if (several && at !== undefined) onAt((at + by + pictures.length) % pictures.length)
  }
  return (
    <Dialog open={at !== undefined} onOpenChange={open => (open ? undefined : onAt(undefined))}>
      <DialogContent
        className="gap-2 p-2 sm:max-w-[min(96vw,110rem)]"
        onKeyDown={event => {
          if (event.key === 'ArrowLeft') move(-1)
          if (event.key === 'ArrowRight') move(1)
        }}
      >
        <div className="flex h-6 items-center gap-1 pr-8 pl-1">
          <DialogTitle className="min-w-0 truncate">{picture?.name}</DialogTitle>
          <DialogDescription className="shrink-0">
            {several ? `${(at ?? last) + 1} of ${pictures.length}` : ''}
          </DialogDescription>
          <span className="flex-1" />
          <Button variant="ghost" size="sm" aria-pressed={actual} onClick={() => setActual(!actual)}>
            {actual ? <ZoomOut data-icon="inline-start" /> : <ZoomIn data-icon="inline-start" />}
            {actual ? 'Fit' : 'Full size'}
          </Button>
          {several ? (
            <>
              <Button variant="ghost" size="icon-sm" aria-label="Previous picture" onClick={() => move(-1)}>
                <ChevronLeft />
              </Button>
              <Button variant="ghost" size="icon-sm" aria-label="Next picture" onClick={() => move(1)}>
                <ChevronRight />
              </Button>
            </>
          ) : null}
        </div>
        <div className="grid max-h-[86dvh] min-h-40 place-items-center overflow-auto rounded-md bg-stage">
          {picture === undefined ? null : (
            <PictureImage
              key={picture.path}
              {...picture}
              className={actual ? 'max-w-none' : 'max-h-[86dvh] max-w-full object-contain'}
            />
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}

const LAYOUTS = {
  /** Large enough to judge a likeness. */
  large: {list: 'flex flex-col gap-1.5', item: 'w-full', image: 'w-full'},
  thumbs: {list: 'flex flex-wrap gap-1.5', item: 'max-w-full', image: 'max-h-36 max-w-full'},
  small: {list: 'flex flex-wrap gap-1', item: 'size-12', image: 'size-full object-cover'},
} as const

/** Pictures by their paths on the daemon's machine. A click shows one at its full size. */
export function Pictures({
  pictures,
  layout,
}: {
  readonly pictures: ReadonlyArray<Shown>
  readonly layout: keyof typeof LAYOUTS
}) {
  const [at, setAt] = useState<number | undefined>(undefined)
  const styles = LAYOUTS[layout]
  if (pictures.length === 0) return null
  return (
    <>
      <ul className={styles.list}>
        {pictures.map((picture, index) => (
          <li key={picture.path} className={cn('flex min-w-0', styles.item)}>
            <PictureButton picture={picture} image={styles.image} onOpen={() => setAt(index)} />
          </li>
        ))}
      </ul>
      <Viewer pictures={pictures} at={at} onAt={setAt} />
    </>
  )
}

function PictureButton({
  picture,
  image,
  onOpen,
}: {
  readonly picture: Shown
  readonly image: string
  readonly onOpen: () => void
}) {
  const {ref, seen} = useSeen()
  return (
    <button
      type="button"
      title="Show it large"
      onClick={onOpen}
      className="flex max-w-full min-w-12 flex-1 cursor-zoom-in overflow-hidden rounded-md border bg-stage outline-none hover:border-ring focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40"
    >
      <span ref={ref} className="flex min-h-12 w-full justify-center">
        {seen ? <PictureImage {...picture} className={image} /> : null}
      </span>
    </button>
  )
}
