import {TriangleAlert, X} from 'lucide-react'
import {useState, type ReactNode} from 'react'
import {Button} from '~/components/ui/button'
import {Spinner} from '~/components/ui/spinner'
import {previewOf, type DraftPicture} from '~/state/agents'
import {cn} from '~/lib/utils'

const SIZES = {small: 'size-12', large: 'size-18'} as const

/** Pictures of a draft, each with a way to leave it out. */
export function PictureStrip({
  pictures,
  size,
  onRemove,
  children,
}: {
  readonly pictures: ReadonlyArray<DraftPicture>
  readonly size: keyof typeof SIZES
  readonly onRemove: (id: number) => void
  readonly children?: ReactNode
}) {
  const problems = pictures.filter(({problem}) => problem !== undefined)
  return (
    <div className="flex flex-col gap-1.5">
      <ul aria-label="Pictures" className="flex flex-wrap gap-1.5">
        {pictures.map(({id, name, path, problem}, index) => (
          <li key={id} className={cn('relative', SIZES[size])} title={name}>
            <span
              className={cn(
                'grid size-full place-items-center overflow-hidden rounded-md border bg-muted text-muted-foreground',
                problem !== undefined && 'border-destructive text-destructive',
              )}
            >
              {problem !== undefined ? (
                <TriangleAlert className="size-3.5" aria-label={`${name} cannot be used`} />
              ) : path === undefined ? (
                <Spinner className="size-3.5" aria-label={`Reading ${name}`} />
              ) : (
                <img src={previewOf(path)} alt={`Picture ${index + 1}: ${name}`} className="size-full object-cover" />
              )}
            </span>
            <span className="absolute -top-1.5 -right-1.5 rounded-sm bg-background shadow-sm">
              <Button variant="outline" size="icon-xs" aria-label={`Remove ${name}`} onClick={() => onRemove(id)}>
                <X />
              </Button>
            </span>
          </li>
        ))}
        {children}
      </ul>
      {problems.map(({id, problem}) => (
        <p key={id} role="alert" className="text-2xs text-destructive">
          {problem}
        </p>
      ))}
    </div>
  )
}

/** A button of any look that opens the picker of the system. */
export function PicturePicker({
  onFiles,
  children,
}: {
  readonly onFiles: (files: ReadonlyArray<File>) => void
  readonly children: (open: () => void) => ReactNode
}) {
  const [input, setInput] = useState<HTMLInputElement | null>(null)
  return (
    <>
      <input
        ref={setInput}
        type="file"
        accept="image/*"
        multiple
        hidden
        data-picture-input
        onChange={event => {
          onFiles([...(event.target.files ?? [])])
          event.target.value = ''
        }}
      />
      {children(() => input?.click())}
    </>
  )
}
