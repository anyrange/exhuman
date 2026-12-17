// Scene: light mood and rig, ground shadow, backdrop.
import {act, live} from '../../lib/edit.ts'
import {useCommand} from '../../lib/query.ts'
import {Button} from '../../ui/Button.tsx'
import {Choices, ColorField, Toggle} from '../../ui/Fields.tsx'
import {Section} from '../../ui/Section.tsx'
import {Slider} from '../../ui/Slider.tsx'
import {LoadError, Loading, PanelHeader, humanize} from './common.tsx'
import {useCatalog} from './data.ts'

interface Ctl {
  key: string
  label: string
  unit: string
  min: number
  max: number
  value: number
}

export function ScenePanel({session}: {session: string}) {
  const {data, error, loading} = useCommand(session, 'scene.params', {})
  const moods = useCatalog<{id: string}>(session, 'lights').map(m => m.id)
  if (loading) return <Loading what="scene" />
  if (error && !data) return <LoadError error={error} />
  const controls = (data?.controls ?? []) as Ctl[]
  return (
    <div className="panel">
      <PanelHeader title="Scene" />
      <Section title="Light">
        <Choices
          label="Light mood"
          wrap
          value={data?.mood ?? null}
          onChange={mood => void act(session, 'scene.light', {mood})}
          options={moods.map(m => ({value: m, label: humanize(m)}))}
        />
        {controls.map(c => (
          <Slider
            key={c.key}
            label={c.label}
            value={c.value}
            min={c.min}
            max={c.max}
            unit={c.unit}
            step={c.key === 'exposure' ? 0.05 : 1}
            onLive={v => live(session, `light:${c.key}`, 'scene.light', {values: {[c.key]: v}})}
            onCommit={v => live(session, `light:${c.key}`, 'scene.light', {values: {[c.key]: v}}, true)}
          />
        ))}
        <Toggle
          label="Ground shadow"
          checked={data?.floor !== false}
          onChange={floor => void act(session, 'scene.light', {floor})}
        />
      </Section>
      <Section title="Backdrop">
        <ColorField
          label="Solid backdrop"
          placeholder="Mood gradient"
          value={data?.backdrop ?? null}
          onChange={color => void act(session, 'scene.backdrop', {color})}
        />
        <Button
          size="sm"
          variant="quiet"
          disabled={!data?.backdrop}
          onClick={() => void act(session, 'scene.backdrop', {color: 'none'})}
        >
          Use the mood gradient
        </Button>
      </Section>
    </div>
  )
}
