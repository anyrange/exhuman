import {GROOM_ZONE_KEYS, type GroomControl} from '@exhuman/contracts'
import {call, useSend} from '~/components/inspector/calls'
import {ControlGroup, GroupReset} from '~/components/inspector/ControlGroup'
import {ControlRow, ResetButton} from '~/components/inspector/ControlRow'
import {Segments} from '~/components/inspector/Segments'
import type {Touched} from '~/components/inspector/touched'
import {useAction} from '~/components/inspector/useAction'
import {ValueRow} from '~/components/inspector/ValueRow'
import {groomGroups, groomSpec, overriddenZones, ZONES, zoneValue, type HairParams, type Zone} from './hair'

interface GroomProps {
  readonly params: HairParams
  readonly touched: Touched
}

function GroomRow({
  control,
  zone,
  params,
  touched,
}: GroomProps & {readonly control: GroomControl; readonly zone: Zone}) {
  const id = `groom.${zone}.${control.key}`
  const send = useSend(id)
  const spec = groomSpec(control.key)
  const {value, inherited, overridden} = zoneValue(params, zone, control)
  const follow = useAction(`${id}:follow`)
  const zoneKey = GROOM_ZONE_KEYS.find(key => key === control.key)
  return (
    <ValueRow
      id={id}
      label={spec.label}
      name={zone === 'all' ? spec.label : `${zone} ${spec.label.toLowerCase()}`}
      unit={spec.unit}
      value={value}
      min={control.min}
      max={control.max}
      step={spec.step}
      rest={inherited === null ? undefined : {value: inherited}}
      set={zone === 'all' ? undefined : overridden}
      action={
        overridden && zoneKey !== undefined ? (
          <ResetButton
            label={`Match the whole head (${inherited ?? 'unset'}${spec.unit})`}
            run={() => void follow.run(call('hair.groom', {zone, clear: [zoneKey]}))}
          />
        ) : undefined
      }
      note={
        follow.problem?.message ??
        (spec.hybridOnly && params.renderMode === 'strands' ? 'hybrid rendering only' : undefined)
      }
      touched={overridden ? touched.at(id) : touched.at(id, `groom.all.${control.key}`)}
      send={(next, coalesce) => send(call('hair.groom', {values: {[control.key]: next}, zone}), coalesce)}
    />
  )
}

const RENDER_MODES = [
  {id: 'hybrid', label: 'Hybrid'},
  {id: 'strands', label: 'Strands'},
] as const

function RenderModeRow({params, touched}: GroomProps) {
  const action = useAction('hair:render-mode')
  return (
    <ControlRow id="renderMode" label="Rendering" problem={action.problem} touched={touched.at('renderMode')}>
      <div className="col-span-2">
        <Segments
          label="Strand rendering"
          segments={RENDER_MODES}
          value={RENDER_MODES.find(mode => mode.id === params.renderMode)?.id}
          fill
          disabled={action.pending !== undefined || action.problem?.unavailable === true}
          onSelect={renderMode => void action.run(call('hair.groom', {renderMode}))}
        />
      </div>
    </ControlRow>
  )
}

const touchedIn = (controls: ReadonlyArray<GroomControl>, touched: Touched) =>
  touched.at(...controls.flatMap(control => ZONES.map(zone => `groom.${zone.id}.${control.key}`)))

function ShapeGroup({
  controls,
  zone,
  onZone,
  ...props
}: GroomProps & {
  readonly controls: ReadonlyArray<GroomControl>
  readonly zone: Zone
  readonly onZone: (zone: Zone) => void
}) {
  const own = overriddenZones(props.params)
  const action = useAction('hair:reset-groom')
  const {style, color} = props.params
  const styleId = style.id
  return (
    <ControlGroup
      title="Shape"
      meta={zone === 'all' ? 'whole head' : `${zone} only`}
      touched={touchedIn(controls, props.touched)}
      problem={action.problem}
      action={
        styleId === null ? undefined : (
          <GroupReset
            label="Reset groom"
            disabled={action.pending !== undefined}
            onReset={() => void action.run(call('hair.set', {style: styleId, ...(color !== null ? {color} : {})}))}
          />
        )
      }
    >
      <div className="pb-1">
        <Segments
          label="Part of the head"
          segments={ZONES.map(entry => ({
            ...entry,
            mark: own.has(entry.id) ? 'has its own values' : undefined,
          }))}
          value={zone}
          fill
          onSelect={onZone}
        />
      </div>
      {controls.map(control => (
        <GroomRow key={`${zone}.${control.key}`} {...props} control={control} zone={zone} />
      ))}
    </ControlGroup>
  )
}

export function GroomPanel({
  zone,
  onZone,
  ...props
}: GroomProps & {readonly zone: Zone; readonly onZone: (zone: Zone) => void}) {
  return groomGroups(props.params.groom).map(({name, controls}) =>
    name === 'Shape' ? (
      <ShapeGroup key={name} {...props} controls={controls} zone={zone} onZone={onZone} />
    ) : (
      <ControlGroup
        key={name}
        title={name}
        defaultOpen={name === 'Strands'}
        meta={controls.map(control => groomSpec(control.key).label.toLowerCase()).join(', ')}
        touched={touchedIn(controls, props.touched)}
      >
        {name === 'Strands' && props.params.renderMode !== null ? <RenderModeRow {...props} /> : null}
        {controls.map(control => (
          <GroomRow key={control.key} {...props} control={control} zone="all" />
        ))}
      </ControlGroup>
    ),
  )
}
