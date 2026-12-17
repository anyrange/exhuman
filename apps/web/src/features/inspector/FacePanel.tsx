// Face: shape sliders, anatomy rows and expression from face.params.
import {act, live} from '../../lib/edit.ts'
import {useCommand} from '../../lib/query.ts'
import {Choices} from '../../ui/Fields.tsx'
import {Section} from '../../ui/Section.tsx'
import {Slider} from '../../ui/Slider.tsx'
import {LoadError, Loading, PanelHeader, groupBy, humanize} from './common.tsx'
import {useAgentTouched} from './data.ts'

interface Ctl {
  key: string
  label: string
  group: string
  min: number
  max: number
  value: number
}
interface Row {
  key: string
  label: string
  min: number
  max: number
  left: number
  right: number
}

function ShapeRow({session, c}: {session: string; c: Ctl}) {
  const flash = useAgentTouched(session, p => p.startsWith('head.values'))
  return (
    <Slider
      label={c.label}
      value={c.value}
      min={c.min}
      max={c.max}
      step={1}
      flash={flash}
      onLive={v => live(session, `face:${c.key}`, 'face.set', {values: {[c.key]: v}})}
      onCommit={v => live(session, `face:${c.key}`, 'face.set', {values: {[c.key]: v}}, true)}
    />
  )
}

export function FacePanel({session}: {session: string}) {
  const {data, error, loading} = useCommand(session, 'face.params', {})
  if (loading) return <Loading what="face controls" />
  if (error && !data) return <LoadError error={error} />
  const shape = (data?.shape ?? []) as Ctl[]
  const anatomy = (data?.anatomy ?? {}) as Record<string, Row[]>
  const expression = data?.expression as {presets: string[]; channels: Ctl[]; gaze: {x: number; y: number}} | undefined
  return (
    <div className="panel">
      <PanelHeader title="Face" />
      {expression && (
        <Section title="Expression">
          <Choices
            label="Expression preset"
            wrap
            value={null}
            onChange={preset => void act(session, 'face.expression', {preset})}
            options={expression.presets.map(p => ({value: p, label: humanize(p)}))}
          />
          <Slider
            label="Gaze left–right"
            value={expression.gaze.x}
            min={-1}
            max={1}
            step={0.01}
            onCommit={v => void act(session, 'face.expression', {gaze: [v, expression.gaze.y]})}
          />
          <Slider
            label="Gaze down–up"
            value={expression.gaze.y}
            min={-1}
            max={1}
            step={0.01}
            onCommit={v => void act(session, 'face.expression', {gaze: [expression.gaze.x, v]})}
          />
        </Section>
      )}
      {groupBy(shape, c => c.group).map(([group, list], i) => (
        <Section key={group} title={group} open={i < 2}>
          {list.map(c => (
            <ShapeRow key={c.key} session={session} c={c} />
          ))}
        </Section>
      ))}
      {expression &&
        groupBy(expression.channels, c => c.group).map(([group, list]) => (
          <Section key={`x-${group}`} title={`Expression: ${group}`} open={false}>
            {list.map(c => (
              <Slider
                key={c.key}
                label={c.label}
                value={c.value}
                min={c.min}
                max={c.max}
                step={0.01}
                onLive={v => live(session, `expr:${c.key}`, 'face.expression', {values: {[c.key]: v}})}
                onCommit={v => live(session, `expr:${c.key}`, 'face.expression', {values: {[c.key]: v}}, true)}
              />
            ))}
          </Section>
        ))}
      {Object.entries(anatomy).map(([group, rows]) => (
        <Section key={`a-${group}`} title={`Anatomy: ${group}`} open={false}>
          {rows.map(r => (
            <Slider
              key={r.key}
              label={r.label}
              value={r.left}
              min={r.min}
              max={r.max}
              step={1}
              note={r.left !== r.right ? `Left ${r.left}, right ${r.right}; editing sets both` : undefined}
              onLive={v => live(session, `anat:${r.key}`, 'face.set', {anatomy: true, values: {[r.key]: v}})}
              onCommit={v => live(session, `anat:${r.key}`, 'face.set', {anatomy: true, values: {[r.key]: v}}, true)}
            />
          ))}
        </Section>
      ))}
    </div>
  )
}
