// Skin, eyes and makeup from look.params.
import {act, live} from '../../lib/edit.ts'
import {useCommand} from '../../lib/query.ts'
import {Button} from '../../ui/Button.tsx'
import {ColorField, SelectField, Toggle} from '../../ui/Fields.tsx'
import {Section} from '../../ui/Section.tsx'
import {Slider} from '../../ui/Slider.tsx'
import {LoadError, Loading, PanelHeader, humanize} from './common.tsx'
import {useState} from 'react'

interface SkinCtl {
  key: string
  label: string
  min: number
  max: number
  step: number
  unit: string
  value: number
}
interface EyeField {
  key: string
  label: string
  type: 'color' | 'range'
  min: number
  max: number
  value: number | string
}
type Layer = 'Foundation' | 'Eyes' | 'Blush' | 'Lips'

function Makeup({
  session,
  layer,
  values,
  types,
}: {
  session: string
  layer: Layer
  values: Record<string, unknown>
  types?: string[] | undefined
}) {
  const set = (k: string, v: unknown) => void act(session, 'makeup.set', {layer, values: {[k]: v as number}})
  return (
    <Section title={layer} open={false}>
      {Object.entries(values).map(([k, v]) => {
        if (k === 'Type' && types)
          return (
            <SelectField
              key={k}
              label="Type"
              value={String(v)}
              options={types.map(t => ({value: t, label: humanize(t)}))}
              onChange={t => set(k, t)}
            />
          )
        if (typeof v === 'boolean') return <Toggle key={k} label={humanize(k)} checked={v} onChange={b => set(k, b)} />
        if (typeof v === 'string' && v.startsWith('#'))
          return <ColorField key={k} label={humanize(k)} value={v} onChange={c => set(k, c)} />
        if (typeof v === 'number') {
          const preset = k === 'PresetIndex'
          return (
            <Slider
              key={k}
              label={preset ? 'Foundation shade' : humanize(k)}
              value={v}
              min={0}
              max={preset ? 34 : 1}
              step={preset ? 1 : 0.01}
              onCommit={n => set(k, n)}
            />
          )
        }
        return null
      })}
    </Section>
  )
}

export function LookPanel({session}: {session: string}) {
  const {data, error, loading} = useCommand(session, 'look.params', {})
  const [eyePreset, setEyePreset] = useState('1')
  if (loading) return <Loading what="skin, eye and makeup controls" />
  if (error && !data) return <LoadError error={error} />
  const skin = data?.skin as {
    tone: string
    tones: string[]
    finishes: string[]
    library: string
    libraries: Record<string, string>
    groups: {name: string; controls: SkinCtl[]}[]
  }
  const eyes = data?.eyes as {source: string | null; presets: number; fields: EyeField[]}
  const makeup = data?.makeup as {types: Record<string, string[]>; layers: Record<Layer, Record<string, unknown>>}
  return (
    <div className="panel">
      <PanelHeader title="Skin & eyes" />
      <Section title="Skin tone">
        <div className="swatches" role="radiogroup" aria-label="Skin tone">
          {skin.tones.map((hex, i) => (
            <button
              key={hex}
              type="button"
              role="radio"
              aria-checked={hex.toLowerCase() === skin.tone.toLowerCase()}
              aria-label={`Tone ${i + 1} ${hex}`}
              className="swatch"
              style={{background: hex}}
              onClick={() => void act(session, 'skin.set', {tone: i})}
            />
          ))}
        </div>
        <ColorField label="Custom tone" value={skin.tone} onChange={tone => void act(session, 'skin.set', {tone})} />
        <SelectField
          label="Finish"
          value=""
          options={[{value: '', label: 'Apply a finish…'}, ...skin.finishes.map(f => ({value: f, label: f}))]}
          onChange={finish => finish && void act(session, 'skin.set', {finish})}
        />
        <SelectField
          label="Surface"
          value={skin.library}
          options={Object.entries(skin.libraries).map(([value, label]) => ({value, label}))}
          onChange={library => void act(session, 'skin.set', {library})}
        />
      </Section>
      {skin.groups.map(g => (
        <Section key={g.name} title={`Skin: ${g.name}`} open={false}>
          {g.controls.map(c => (
            <Slider
              key={c.key}
              label={c.label}
              value={c.value}
              min={c.min}
              max={c.max}
              step={c.step}
              unit={c.unit}
              onLive={v => live(session, `skin:${c.key}`, 'skin.set', {values: {[c.key]: v}})}
              onCommit={v => live(session, `skin:${c.key}`, 'skin.set', {values: {[c.key]: v}}, true)}
            />
          ))}
        </Section>
      ))}
      <Section title="Eyes">
        <div className="inline-form">
          <SelectField
            label="Creator eye preset"
            value={eyePreset}
            options={Array.from({length: eyes.presets}, (_, i) => ({value: String(i + 1), label: `Preset ${i + 1}`}))}
            onChange={setEyePreset}
          />
          <Button size="sm" onClick={() => void act(session, 'eyes.preset', {index: Number(eyePreset)})}>
            Apply
          </Button>
        </div>
        {eyes.fields.map(f =>
          f.type === 'color' ? (
            <ColorField
              key={f.key}
              label={f.label}
              value={String(f.value)}
              onChange={c => void act(session, 'eyes.set', {values: {[f.key]: c}})}
            />
          ) : (
            <Slider
              key={f.key}
              label={f.label}
              value={Number(f.value)}
              min={f.min}
              max={f.max}
              step={1}
              onLive={v => live(session, `eye:${f.key}`, 'eyes.set', {values: {[f.key]: v}})}
              onCommit={v => live(session, `eye:${f.key}`, 'eyes.set', {values: {[f.key]: v}}, true)}
            />
          ),
        )}
      </Section>
      {(Object.keys(makeup.layers) as Layer[]).map(layer => (
        <Makeup key={layer} session={session} layer={layer} values={makeup.layers[layer]} types={makeup.types[layer]} />
      ))}
    </div>
  )
}
