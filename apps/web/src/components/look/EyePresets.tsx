import type {EyeParams} from '@exhuman/contracts'
import {call} from '~/components/inspector/calls'
import {useCatalog} from '~/components/inspector/catalog'
import {CatalogNotice} from '~/components/inspector/CatalogNotice'
import {Hint} from '~/components/inspector/Feedback'
import {OptionGrid} from '~/components/inspector/OptionGrid'
import type {Pick} from '~/components/inspector/steps'
import {useAction} from '~/components/inspector/useAction'
import {unevenEyes} from './model'

export function EyePresets({
  eyes,
  current,
  touched,
}: {
  readonly eyes: EyeParams
  readonly current: Pick | undefined
  readonly touched: number | undefined
}) {
  const catalog = useCatalog('eyes')
  const names = new Map(catalog.rows.map(row => [Number(row.id), row.name]))
  const preset = useAction('eyes:preset')
  const source = useAction('eyes:procedural')
  const ids = Array.from({length: eyes.presets}, (_, index) => index + 1)
  const numbered = ids.every(id => /^(Preset )?\d+$/.test(names.get(id) ?? String(id)))
  const iris = eyes.fields.find(field => field.type === 'color')
  const creator = eyes.source === 'creator'
  const uneven = creator ? [] : unevenEyes(eyes)
  return (
    <div className="flex flex-col gap-1.5">
      <OptionGrid
        id="eyes:source"
        label="Eye preset"
        columns={numbered ? 6 : 3}
        options={ids.map(id => {
          const name = names.get(id) ?? `Preset ${id}`
          return numbered ? {id, name, label: String(id)} : {id, label: name}
        })}
        value={ids.find(id => id === current?.id)}
        pending={preset.pending}
        problem={preset.problem}
        touched={touched}
        onSelect={index => void preset.run(call('eyes.preset', {index}), String(index))}
      />
      {iris !== undefined ? (
        <OptionGrid
          label="Eye source"
          columns={1}
          options={[{id: 'studio', label: 'Procedural eyes'}]}
          value={creator ? undefined : 'studio'}
          pending={source.pending}
          problem={source.problem}
          onSelect={id => void source.run(call('eyes.set', {values: {[iris.key]: iris.value}}), id)}
        />
      ) : null}
      {catalog.failure !== undefined ? <CatalogNotice catalog={catalog} what="eye names" /> : null}
      <Hint>
        {creator
          ? 'A preset is on. Changing a procedural control below replaces it.'
          : 'The procedural controls below are on. Picking a preset replaces them.'}
      </Hint>
      {uneven.length > 0 ? (
        <Hint>The eyes differ in {uneven.join(', ')}. The controls show the left eye, and changing one sets both.</Hint>
      ) : null}
    </div>
  )
}
