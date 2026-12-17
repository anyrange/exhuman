// Hair: style library, colour, groom controls (whole head or per zone), brows, lashes.
import clsx from 'clsx'
import {useState} from 'react'
import {act, live} from '../../lib/edit.ts'
import {useCommand} from '../../lib/query.ts'
import {Choices, ColorField, SelectField} from '../../ui/Fields.tsx'
import {Section} from '../../ui/Section.tsx'
import {Slider} from '../../ui/Slider.tsx'
import {LoadError, Loading, PanelHeader, humanize} from './common.tsx'
import {useAgentTouched, useCatalog} from './data.ts'

interface Style {
  id: string
  name: string
  color: string | null
  source: string
}
interface GroomCtl {
  key: string
  min: number
  max: number
  value: number | null
  zoned: boolean
}
type Zone = 'all' | 'fringe' | 'sides' | 'back'

export function HairPanel({session}: {session: string}) {
  const {data, error, loading} = useCommand(session, 'hair.params', {})
  const styles = useCatalog<Style>(session, 'hairstyles')
  const [zone, setZone] = useState<Zone>('all')
  const flash = useAgentTouched(session, p => p.startsWith('look.hair') || p.startsWith('look.groom'))
  if (loading) return <Loading what="hair" />
  if (error && !data) return <LoadError error={error} />
  const current = data?.style as {id: string; name: string | null}
  const groom = (data?.groom ?? []) as GroomCtl[]
  const zones = data?.zones as Record<Exclude<Zone, 'all'>, Record<string, number | null>> | null
  const brows = data?.brows as {color: string | null; density: number; length: number; softness: number}
  const lashes = data?.lashes as {shape: string; shapes: string[]; values: Record<string, number>}
  const hasHair = current.id !== 'none'
  const groups = [
    {title: 'Studio grooms', list: styles.filter(s => s.source !== 'procedural')},
    {title: 'Procedural cuts', list: styles.filter(s => s.source === 'procedural')},
  ]
  const shown = zone === 'all' ? groom : groom.filter(g => g.zoned)
  return (
    <div className="panel">
      <PanelHeader title="Hair">{hasHair && <span className="muted">{current.name ?? current.id}</span>}</PanelHeader>
      <Section title="Style">
        {groups.map(
          g =>
            g.list.length > 0 && (
              <div key={g.title} className="cards" role="radiogroup" aria-label={g.title}>
                <p className="cards-title">{g.title}</p>
                {g.list.map(s => (
                  <button
                    key={s.id}
                    type="button"
                    role="radio"
                    aria-checked={current.id === s.id}
                    className={clsx('card', current.id === s.id && 'is-on')}
                    onClick={() => void act(session, 'hair.set', {style: s.id})}
                  >
                    {s.color && <span className="card-swatch" style={{background: s.color}} aria-hidden />}
                    <span>{s.name}</span>
                  </button>
                ))}
              </div>
            ),
        )}
        <button
          type="button"
          className={clsx('card card-none', !hasHair && 'is-on')}
          aria-pressed={!hasHair}
          onClick={() => void act(session, 'hair.set', {style: 'none'})}
        >
          No hair
        </button>
      </Section>
      {hasHair && (
        <Section title="Colour">
          <div className={clsx(flash && 'is-flash-block')}>
            <ColorField
              label="Hair colour"
              value={data?.color ?? null}
              onChange={color => void act(session, 'hair.color', {color})}
            />
            {data?.rootColor !== undefined && groom.length > 0 && (
              <ColorField
                label="Root colour"
                placeholder="Same as hair colour"
                value={data?.rootColor ?? null}
                onChange={rootColor => void act(session, 'hair.color', {color: data!.color!, rootColor})}
              />
            )}
          </div>
        </Section>
      )}
      {groom.length > 0 && (
        <Section title="Groom">
          <Choices
            label="Groom zone"
            value={zone}
            onChange={setZone}
            options={(['all', 'fringe', 'sides', 'back'] as Zone[]).map(z => ({
              value: z,
              label: z === 'all' ? 'Whole head' : humanize(z),
            }))}
          />
          {data?.renderMode && (
            <Choices
              label="Strand rendering"
              value={data.renderMode as 'strands' | 'hybrid'}
              onChange={renderMode => void act(session, 'hair.groom', {renderMode})}
              options={[
                {value: 'strands', label: 'Strands'},
                {value: 'hybrid', label: 'Hybrid'},
              ]}
            />
          )}
          {shown.map(g => {
            const value = zone === 'all' ? g.value : (zones?.[zone]?.[g.key] ?? g.value)
            const control = `groom:${zone}:${g.key}`
            return (
              <Slider
                key={`${zone}-${g.key}`}
                label={humanize(g.key)}
                value={value}
                min={g.min}
                max={g.max}
                step={g.key === 'density' ? 100 : 1}
                onLive={v => live(session, control, 'hair.groom', {values: {[g.key]: v}, zone})}
                onCommit={v => live(session, control, 'hair.groom', {values: {[g.key]: v}, zone}, true)}
              />
            )
          })}
        </Section>
      )}
      <Section title="Brows" open={false}>
        <ColorField
          label="Brow colour"
          value={brows.color}
          onChange={color => void act(session, 'brows.set', {color})}
        />
        {(['density', 'length', 'softness'] as const).map(k => (
          <Slider
            key={k}
            label={humanize(k)}
            value={brows[k]}
            min={0}
            max={100}
            step={1}
            onCommit={v => void act(session, 'brows.set', {[k]: v})}
          />
        ))}
      </Section>
      <Section title="Lashes" open={false}>
        <SelectField
          label="Shape"
          value={lashes.shape}
          options={lashes.shapes.map(s => ({value: s, label: humanize(s)}))}
          onChange={shape => void act(session, 'lashes.set', {shape})}
        />
        {Object.entries(lashes.values).map(([k, v]) => (
          <Slider
            key={k}
            label={humanize(k)}
            value={v}
            min={0}
            max={1}
            step={0.01}
            onCommit={n => void act(session, 'lashes.set', {values: {[k]: n}})}
          />
        ))}
      </Section>
    </div>
  )
}
