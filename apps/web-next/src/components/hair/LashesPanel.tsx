import {call, useSend} from '~/components/inspector/calls'
import {useCatalog} from '~/components/inspector/catalog'
import {ColorRow} from '~/components/inspector/ColorRow'
import {ControlGroup} from '~/components/inspector/ControlGroup'
import {humanize} from '~/components/inspector/numbers'
import {SelectRow} from '~/components/inspector/SelectRow'
import type {Touched} from '~/components/inspector/touched'
import {useAction} from '~/components/inspector/useAction'
import {ValueRow} from '~/components/inspector/ValueRow'
import {HAIR_SWATCHES, LASH_DYE, lashLabel, type HairParams} from './hair'

const NO_DYE = '#ffffff'

interface LashesProps {
  readonly params: HairParams
  readonly touched: Touched
}

function ShapeRow({params, touched}: LashesProps) {
  const {shape, shapes} = params.lashes
  const catalog = useCatalog('lashes')
  const action = useAction('lashes:shape')
  const names = new Map(catalog.rows.map(row => [row.id, row.name]))
  return (
    <SelectRow
      id="lashes.shape"
      label="Shape"
      options={shapes.map(id => ({id, label: names.get(id) ?? humanize(id)}))}
      value={shape}
      disabled={action.pending !== undefined}
      problem={action.problem}
      touched={touched.at('lashes.shape')}
      onSelect={next => void action.run(call('lashes.set', {shape: next}), next)}
    />
  )
}

function DyeRow({color, touched}: {readonly color: string; readonly touched: number | undefined}) {
  const send = useSend(LASH_DYE)
  return (
    <ColorRow
      id={LASH_DYE}
      label="Dye"
      name="Lash dye"
      value={color}
      swatches={HAIR_SWATCHES}
      reset={{color: NO_DYE, label: 'Remove the dye'}}
      touched={touched}
      send={(next, coalesce) => send(call('lashes.set', {color: next}), coalesce)}
    />
  )
}

export function LashesPanel({params, touched}: LashesProps) {
  const send = useSend('lashes')
  const {shape, values, defaults, dye, range} = params.lashes
  return (
    <ControlGroup title="Lashes" meta={humanize(shape)} defaultOpen={false} touched={touched.under('lashes.')}>
      <ShapeRow params={params} touched={touched} />
      <DyeRow color={dye ?? NO_DYE} touched={touched.at(LASH_DYE)} />
      {Object.entries(values).map(([key, value]) => {
        const initial = defaults[key]
        return (
          <ValueRow
            key={key}
            id={`lashes.${key}`}
            label={lashLabel(key)}
            name={`Lash ${lashLabel(key).toLowerCase()}`}
            value={value}
            min={range[0]}
            max={range[1]}
            step={0.01}
            rest={initial === undefined ? undefined : {value: initial}}
            touched={touched.at(`lashes.${key}`)}
            send={(next, coalesce) => send(call('lashes.set', {values: {[key]: next}}), coalesce)}
          />
        )
      })}
    </ControlGroup>
  )
}
