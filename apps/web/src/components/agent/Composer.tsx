import {ArrowUp, ImagePlus, Square} from 'lucide-react'
import {useEffect, useRef, type ReactNode} from 'react'
import {Button} from '~/components/ui/button'
import {InputGroup, InputGroupAddon, InputGroupTextarea} from '~/components/ui/input-group'
import {Spinner} from '~/components/ui/spinner'
import {cn} from '~/lib/utils'
import type {DraftPicture} from '~/state/agents'
import {PicturePicker, PictureStrip} from './PictureStrip'
import type {PictureIntake} from './usePictures'

/** Text and pictures for an agent. Enter sends, Shift and Enter begin a new line. */
export function Composer({
  placeholder,
  text,
  pictures,
  intake,
  ready,
  sending,
  sendLabel,
  problem,
  focus,
  disabled = false,
  children,
  onText,
  onSend,
  onStop,
}: {
  readonly placeholder: string
  readonly text: string
  /** Undefined while they are shown, and added, somewhere larger. */
  readonly pictures: ReadonlyArray<DraftPicture> | undefined
  readonly intake: PictureIntake
  readonly ready: boolean
  readonly sending: boolean
  /** Words for the button when it does more than send. */
  readonly sendLabel?: string | undefined
  readonly problem: string | undefined
  /** Takes the focus when this changes to something that is set. */
  readonly focus: string | undefined
  readonly disabled?: boolean
  /** Choices beside the buttons. */
  readonly children?: ReactNode
  readonly onText: (text: string) => void
  readonly onSend: () => void
  /** There while an agent is at work. */
  readonly onStop?: (() => void) | undefined
}) {
  const field = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    if (focus !== undefined) field.current?.focus()
  }, [focus])
  return (
    <form
      className="flex shrink-0 flex-col gap-1.5 border-t bg-card p-2"
      onSubmit={event => {
        event.preventDefault()
        if (ready) onSend()
      }}
    >
      {[problem, intake.refused].map(line =>
        line === undefined ? null : (
          <p key={line} role="alert" className="px-1 text-xs text-destructive">
            {line}
          </p>
        ),
      )}
      <InputGroup className={cn('bg-background', intake.over && 'border-ring ring-2 ring-ring/40')}>
        {pictures === undefined || pictures.length === 0 ? null : (
          <InputGroupAddon align="block-start">
            <PictureStrip pictures={pictures} size="small" onRemove={intake.remove} />
          </InputGroupAddon>
        )}
        <InputGroupTextarea
          ref={field}
          aria-label="Message to the agent"
          value={text}
          placeholder={intake.over ? 'Drop the pictures here' : placeholder}
          disabled={disabled}
          rows={2}
          maxLength={sendLabel === undefined ? 20_000 : 8000}
          className="max-h-48 min-h-12 w-full overflow-y-auto md:text-sm"
          onChange={event => onText(event.target.value)}
          onKeyDown={event => {
            // Enter also ends a word of an input method, and must not send then.
            if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
            event.preventDefault()
            if (ready) onSend()
          }}
        />
        <InputGroupAddon align="block-end">
          {pictures === undefined ? null : (
            <PicturePicker onFiles={intake.add}>
              {open => (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Add pictures"
                  title="Add pictures"
                  disabled={disabled}
                  onClick={open}
                >
                  <ImagePlus />
                </Button>
              )}
            </PicturePicker>
          )}
          <div className="flex min-w-0 flex-1 items-center gap-1">{children}</div>
          {onStop === undefined ? null : (
            <Button variant="outline" size="sm" onClick={onStop}>
              <Square data-icon="inline-start" fill="currentColor" />
              Stop
            </Button>
          )}
          {sendLabel === undefined ? (
            <Button type="submit" size="icon-sm" aria-label="Send" title="Send" disabled={!ready}>
              {sending ? <Spinner aria-label="Sending" /> : <ArrowUp />}
            </Button>
          ) : (
            <Button type="submit" size="sm" disabled={!ready}>
              {sending ? <Spinner data-icon="inline-start" /> : null}
              {sendLabel}
            </Button>
          )}
        </InputGroupAddon>
      </InputGroup>
    </form>
  )
}
