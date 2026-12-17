// Clothing: what is worn (dye, visibility, fit, remove) and the library.
import clsx from 'clsx'
import {ChevronRight, Eye, EyeOff, Plus, X} from 'lucide-react'
import {useState} from 'react'
import {act, live} from '../../lib/edit.ts'
import {useCommand} from '../../lib/query.ts'
import {Button, IconButton} from '../../ui/Button.tsx'
import {ColorField, SelectField, Toggle} from '../../ui/Fields.tsx'
import {Section} from '../../ui/Section.tsx'
import {Slider} from '../../ui/Slider.tsx'
import {LoadError, Loading, PanelHeader, groupBy, humanize} from './common.tsx'
import {useCatalog} from './data.ts'

interface Item {
  id: string
  name: string
  type: string
  preset: string | null
  visible: boolean
  color: string | null
  fabric: string | null
  regions: string[]
  detail?: Record<string, {fabric: string; fit: Record<string, number>; material: Record<string, unknown>}>
}
interface Garment {
  id: string
  name: string
  type: string
  slot: string | null
  accessory: boolean
}

function Worn({
  session,
  item,
  ranges,
  fabrics,
}: {
  session: string
  item: Item
  ranges: Record<string, [number, number]>
  fabrics: string[]
}) {
  const [open, setOpen] = useState(false)
  const fit = item.detail?.whole?.fit ?? {}
  return (
    <li className={clsx('worn', !item.visible && 'is-hidden')}>
      <div className="worn-row">
        <button
          type="button"
          className="worn-expand"
          aria-expanded={open}
          aria-label={`${open ? 'Hide' : 'Show'} fit for ${item.name}`}
          onClick={() => setOpen(o => !o)}
        >
          <ChevronRight size={14} className={clsx('chev', open && 'is-open')} aria-hidden />
        </button>
        <span className="worn-name">{item.name}</span>
        <IconButton
          label={item.visible ? `Hide ${item.name}` : `Show ${item.name}`}
          onClick={() => void act(session, 'clothing.visible', {garment: item.id, visible: !item.visible})}
        >
          {item.visible ? <Eye size={14} /> : <EyeOff size={14} />}
        </IconButton>
        <IconButton
          label={`Remove ${item.name}`}
          onClick={() => void act(session, 'clothing.remove', {garment: item.id})}
        >
          <X size={14} />
        </IconButton>
      </div>
      <ColorField
        label={`Dye ${item.name}`}
        value={item.color}
        onChange={color => void act(session, 'clothing.dye', {garment: item.id, color})}
      />
      {open && (
        <div className="worn-fit">
          {fabrics.length > 0 && item.fabric && (
            <SelectField
              label="Fabric"
              value={item.fabric}
              options={fabrics.map(f => ({value: f, label: humanize(f)}))}
              onChange={fabric => void act(session, 'clothing.fit', {garment: item.id, fabric})}
            />
          )}
          {Object.entries(fit).map(([k, v]) => {
            const [min, max] = ranges[k] ?? [Math.min(0, v), Math.max(100, v * 2)]
            const control = `fit:${item.id}:${k}`
            return (
              <Slider
                key={k}
                label={humanize(k)}
                value={v}
                min={min}
                max={max}
                step={max - min <= 10 ? 0.1 : 1}
                onLive={n => live(session, control, 'clothing.fit', {garment: item.id, values: {[k]: n}})}
                onCommit={n => live(session, control, 'clothing.fit', {garment: item.id, values: {[k]: n}}, true)}
              />
            )
          })}
          {!Object.keys(fit).length && (
            <p className="panel-help">
              This garment has no fit controls for the whole piece. Regions: {item.regions.join(', ')}.
            </p>
          )}
        </div>
      )}
    </li>
  )
}

export function ClothingPanel({session}: {session: string}) {
  const {data, error, loading} = useCommand(session, 'clothing.list', {regions: true})
  const garments = useCatalog<Garment>(session, 'garments')
  const looks = useCatalog<{id: string; name: string; garments: string[]}>(session, 'looks')
  const fabrics = useCatalog<{id: string}>(session, 'fabrics').map(f => f.id)
  const [filter, setFilter] = useState('')
  if (loading) return <Loading what="clothing" />
  if (error && !data) return <LoadError error={error} />
  const items = (data?.items ?? []) as Item[]
  const ranges = (data?.fitRanges ?? {}) as Record<string, [number, number]>
  const worn = new Set(items.map(i => i.preset))
  const shownLibrary = garments.filter(
    g => !filter || `${g.name} ${g.type} ${g.id}`.toLowerCase().includes(filter.toLowerCase()),
  )
  return (
    <div className="panel">
      <PanelHeader title="Clothing">
        <Toggle
          label="Show clothing"
          checked={!!data?.shown}
          onChange={visible => void act(session, 'clothing.visible', {garment: 'all', visible})}
        />
      </PanelHeader>
      <Section title={`Wearing (${items.length})`}>
        {items.length ? (
          <ul className="worn-list">
            {items.map(i => (
              <Worn key={i.id} session={session} item={i} ranges={ranges} fabrics={fabrics} />
            ))}
          </ul>
        ) : (
          <p className="panel-help">Nothing worn. Add pieces from the library below.</p>
        )}
        {items.length > 0 && (
          <Button size="sm" variant="quiet" onClick={() => void act(session, 'clothing.remove', {garment: 'all'})}>
            Remove everything
          </Button>
        )}
      </Section>
      <Section title="Looks" open={false}>
        <p className="panel-help">A complete outfit; replaces what is worn.</p>
        <div className="chips">
          {looks.map(l => (
            <button
              key={l.id}
              type="button"
              className="chip"
              title={l.garments.join(', ')}
              onClick={() => void act(session, 'clothing.look', {look: l.id})}
            >
              {l.name}
            </button>
          ))}
        </div>
      </Section>
      <Section title="Library">
        <input
          className="filter"
          type="search"
          placeholder="Filter garments"
          aria-label="Filter garments"
          value={filter}
          onChange={e => setFilter(e.target.value)}
        />
        {groupBy(shownLibrary, g => (g.accessory ? 'Accessories' : 'Garments and shoes')).map(([group, list]) => (
          <div key={group} className="library">
            <p className="cards-title">{group}</p>
            <ul>
              {list.map(g => (
                <li key={g.id} className="library-row">
                  <span className="library-name">{g.name}</span>
                  <span className="library-type">{humanize(g.type)}</span>
                  {worn.has(g.id) ? (
                    <span className="tag">worn</span>
                  ) : (
                    <IconButton
                      label={`Add ${g.name}`}
                      onClick={() => void act(session, 'clothing.add', {garment: g.id})}
                    >
                      <Plus size={14} />
                    </IconButton>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </Section>
    </div>
  )
}
