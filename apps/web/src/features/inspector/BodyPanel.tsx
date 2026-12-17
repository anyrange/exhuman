// Body: every solver control from body.params, grouped, with pins and fitted values.
import {act, live} from '../../lib/edit.ts'
import {num} from '../../lib/format.ts'
import {useCommand} from '../../lib/query.ts'
import {Button} from '../../ui/Button.tsx'
import {Section} from '../../ui/Section.tsx'
import {Slider} from '../../ui/Slider.tsx'
import {LoadError, Loading, PanelHeader, PinToggle, groupBy} from './common.tsx'
import {useAgentTouched} from './data.ts'

interface Control {
  key: string
  id: number
  label: string
  group: string
  unit: string
  value: number
  fitted: number
  min: number
  max: number
  pinned: boolean
  estimated: boolean
  readOnly: boolean
}
interface DetailControl {
  key: string
  label: string
  min: number
  max: number
  unit: string
  left: number | null
  right: number | null
}
interface Detail {
  muscleDefinition: {available: boolean; value: number; min: number; max: number; reason?: string}
  breasts: {controls: DetailControl[]}
  glutes: {controls: DetailControl[]}
}

function BodyRow({session, c}: {session: string; c: Control}) {
  const flash = useAgentTouched(session, p => p === `targets.${c.id}`)
  const off = Math.abs(c.value - c.fitted) > 0.05
  return (
    <Slider
      label={c.label}
      value={c.value}
      min={c.min}
      max={c.max}
      unit={c.unit}
      step={c.unit === 'cm' ? 0.1 : 0.01}
      disabled={c.readOnly}
      flash={flash}
      extra={
        c.readOnly ? (
          <span className="tag">read-only</span>
        ) : (
          <PinToggle
            pinned={c.pinned}
            label={c.label}
            onToggle={() => void act(session, 'body.pin', {keys: [c.key], off: c.pinned})}
          />
        )
      }
      note={
        off ? (
          <>
            Target {num(c.value)}
            {c.unit}, solver reached{' '}
            <strong>
              {num(c.fitted)}
              {c.unit}
            </strong>
          </>
        ) : c.estimated ? (
          'Estimated from the other pins'
        ) : undefined
      }
      onLive={v => live(session, `body:${c.key}`, 'body.set', {values: {[c.key]: v}})}
      onCommit={v => live(session, `body:${c.key}`, 'body.set', {values: {[c.key]: v}}, true)}
    />
  )
}

function DetailRows({
  session,
  region,
  controls,
}: {
  session: string
  region: 'breasts' | 'glutes'
  controls: DetailControl[]
}) {
  return (
    <>
      {controls.map(c => (
        <Slider
          key={c.key}
          label={c.label}
          value={c.left ?? 0}
          min={c.min}
          max={c.max}
          unit={c.unit}
          step={1}
          onLive={v => live(session, `detail:${region}:${c.key}`, 'body.detail', {region, values: {[c.key]: v}})}
          onCommit={v =>
            live(session, `detail:${region}:${c.key}`, 'body.detail', {region, values: {[c.key]: v}}, true)
          }
        />
      ))}
    </>
  )
}

export function BodyPanel({session}: {session: string}) {
  const {data, error, loading} = useCommand(session, 'body.params', {})
  if (loading) return <Loading what="body controls" />
  if (error && !data) return <LoadError error={error} />
  const controls = (data?.controls ?? []) as Control[]
  const detail = data?.detail as Detail | undefined
  const groups = groupBy(controls, c => c.group)
  return (
    <div className="panel">
      <PanelHeader title="Body">
        <span className="muted">{data?.pinnedCount ?? 0} pinned</span>
        <Button
          size="sm"
          variant="quiet"
          disabled={!data?.pinnedCount}
          onClick={() => void act(session, 'body.unpin-all', {})}
        >
          Unpin all
        </Button>
      </PanelHeader>
      <p className="panel-help">
        Measurements in centimetres. Setting a value pins it as a solver target; the solver fits everything else around
        the pins.
      </p>
      {groups.map(([group, list], i) => (
        <Section key={group} title={group} open={i < 3}>
          {list.map(c => (
            <BodyRow key={c.key} session={session} c={c} />
          ))}
        </Section>
      ))}
      {detail && (
        <>
          <Section title="Breasts" open={false}>
            <DetailRows session={session} region="breasts" controls={detail.breasts.controls} />
          </Section>
          <Section title="Glutes" open={false}>
            <DetailRows session={session} region="glutes" controls={detail.glutes.controls} />
          </Section>
          <Section title="Muscle definition" open={false}>
            {detail.muscleDefinition.available ? (
              <Slider
                label="Definition"
                value={detail.muscleDefinition.value}
                min={0}
                max={100}
                unit="%"
                step={1}
                onCommit={v => void act(session, 'body.detail', {region: 'muscleDefinition', values: {value: v}})}
              />
            ) : (
              <p className="panel-help">{detail.muscleDefinition.reason}</p>
            )}
          </Section>
        </>
      )}
    </div>
  )
}
