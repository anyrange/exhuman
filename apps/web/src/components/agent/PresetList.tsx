import {ImagePlus, Lightbulb, Plus} from 'lucide-react'
import {useId, type ReactNode} from 'react'
import {Segments} from '~/components/inspector/Segments'
import {Button} from '~/components/ui/button'
import {DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger} from '~/components/ui/dropdown-menu'
import {Field, FieldContent, FieldDescription, FieldError, FieldLabel, FieldTitle} from '~/components/ui/field'
import {Input} from '~/components/ui/input'
import {Switch} from '~/components/ui/switch'
import {cn} from '~/lib/utils'
import type {DraftPicture, RecreateOptions} from '~/state/agents'
import {MAX_PICTURES} from './pictureSize'
import {PicturePicker, PictureStrip} from './PictureStrip'
import {PRESETS, type Preset} from './presets'
import {readHeight} from './progress'
import type {PictureIntake} from './usePictures'

const [RECREATE_PRESET, ...OTHERS] = PRESETS

function PresetButton({
  preset,
  icon,
  onPick,
}: {
  readonly preset: Preset
  readonly icon?: ReactNode
  readonly onPick: (preset: Preset) => void
}) {
  return (
    <button
      type="button"
      onClick={() => onPick(preset)}
      className="flex w-full items-center gap-3 px-3 py-2 text-left outline-none hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:ring-inset"
    >
      {icon}
      <span className="flex min-w-0 flex-col">
        <span className="text-sm font-medium">{preset.name}</span>
        <span className="text-xs text-muted-foreground">{preset.about}</span>
      </span>
    </button>
  )
}

/** An empty chat: say it in your own words below, or begin with one of these. */
export function PresetList({onPick}: {readonly onPick: (preset: Preset) => void}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3">
      <div className="mt-auto flex flex-col gap-1 pt-3">
        <h2 className="text-base font-semibold tracking-tight">What shall we make?</h2>
        <p className="text-sm text-muted-foreground">
          Describe a change below, or start with a preset. You can undo each step.
        </p>
      </div>
      {RECREATE_PRESET === undefined ? null : (
        <div className="overflow-hidden rounded-lg border bg-background [&>button]:py-3.5">
          <PresetButton
            preset={RECREATE_PRESET}
            icon={<ImagePlus className="size-5 shrink-0 text-muted-foreground" />}
            onPick={onPick}
          />
        </div>
      )}
      <ul className="overflow-hidden rounded-lg border bg-background">
        {OTHERS.map(preset => (
          <li key={preset.id} className="border-b last:border-b-0">
            <PresetButton preset={preset} onPick={onPick} />
          </li>
        ))}
      </ul>
    </div>
  )
}

/** The presets, from any chat. */
export function PresetMenu({onPick}: {readonly onPick: (preset: Preset) => void}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label="Presets" title="Presets" />}>
        <Lightbulb />
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" className="w-60">
        {PRESETS.map(preset => (
          <DropdownMenuItem key={preset.id} onClick={() => onPick(preset)}>
            {preset.name}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function Photos({
  hint,
  pictures,
  intake,
}: {
  readonly hint: string
  readonly pictures: ReadonlyArray<DraftPicture>
  readonly intake: PictureIntake
}) {
  return (
    <PicturePicker onFiles={intake.add}>
      {open => (
        <div
          className={cn(
            'rounded-lg border border-dashed bg-background transition-colors',
            intake.over && 'border-ring bg-accent',
          )}
        >
          {pictures.length === 0 ? (
            <button
              type="button"
              onClick={open}
              className="flex min-h-44 w-full flex-col items-center justify-center gap-2 rounded-lg p-4 text-center outline-none hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring/40"
            >
              <ImagePlus className="size-6 text-muted-foreground" />
              <span className="text-sm font-medium">
                {intake.over ? 'Drop them here' : 'Drop photos here, or choose them'}
              </span>
              <span className="max-w-64 text-xs text-muted-foreground">{hint}</span>
            </button>
          ) : (
            <div className="p-3">
              <PictureStrip pictures={pictures} size="large" onRemove={intake.remove}>
                {pictures.length < MAX_PICTURES ? (
                  <li>
                    <button
                      type="button"
                      aria-label="Add more photos"
                      title="Add more photos"
                      onClick={open}
                      className="grid size-18 place-items-center rounded-md border border-dashed text-muted-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/40"
                    >
                      <Plus className="size-4" />
                    </button>
                  </li>
                ) : null}
              </PictureStrip>
            </div>
          )}
        </div>
      )}
    </PicturePicker>
  )
}

const ROUNDS = [1, 2, 3, 4, 5, 6].map(rounds => ({id: String(rounds), label: String(rounds)}))

function Options({
  options,
  onOptions,
}: {
  readonly options: RecreateOptions
  readonly onOptions: (options: RecreateOptions) => void
}) {
  const id = useId()
  const {problem} = readHeight(options.height)
  return (
    <>
      <Field data-invalid={problem !== undefined}>
        <FieldLabel htmlFor={`${id}-height`}>Height in cm, if you know it</FieldLabel>
        <Input
          id={`${id}-height`}
          value={options.height}
          inputMode="decimal"
          placeholder="Judged from the photos"
          aria-invalid={problem !== undefined}
          onChange={event => onOptions({...options, height: event.target.value})}
        />
        {problem === undefined ? null : <FieldError>{problem}</FieldError>}
      </Field>
      <Field>
        <FieldTitle>Tries at each part, at most</FieldTitle>
        <Segments
          label="Tries at each part, at most"
          fill
          segments={ROUNDS}
          value={String(options.rounds)}
          onSelect={rounds => onOptions({...options, rounds: Number(rounds)})}
        />
        <FieldDescription>It moves on as soon as a part is good. More tries take longer.</FieldDescription>
      </Field>
      <Field orientation="horizontal">
        <FieldContent>
          <FieldLabel htmlFor={`${id}-ask`}>Ask me after each part</FieldLabel>
          <FieldDescription>It waits until you approve, or say what to change.</FieldDescription>
        </FieldContent>
        <Switch id={`${id}-ask`} checked={options.ask} onCheckedChange={ask => onOptions({...options, ask})} />
      </Field>
      <p className="text-xs text-muted-foreground">
        It uses your own agent plan and takes a while; you can keep working. It changes the open character. Adults only,
        and only people who agreed to it.
      </p>
    </>
  )
}

/** A chosen preset that works from photos: where they go, and what else it takes. */
export function PresetSetup({
  preset,
  hint,
  pictures,
  intake,
  options,
  onOptions,
  onBack,
}: {
  readonly preset: Preset
  readonly hint: string
  readonly pictures: ReadonlyArray<DraftPicture>
  readonly intake: PictureIntake
  readonly options: RecreateOptions
  readonly onOptions: (options: RecreateOptions) => void
  readonly onBack: () => void
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-3 [scrollbar-width:thin]">
      <div className="flex flex-col gap-1">
        <div className="flex items-start gap-2">
          <h2 className="min-w-0 flex-1 text-base font-semibold tracking-tight">{preset.name}</h2>
          <Button variant="ghost" size="sm" onClick={onBack}>
            Other presets
          </Button>
        </div>
        <p className="text-sm text-muted-foreground">{preset.about}</p>
      </div>
      <Photos hint={hint} pictures={pictures} intake={intake} />
      {preset.id === 'recreate' ? <Options options={options} onOptions={onOptions} /> : null}
    </div>
  )
}
