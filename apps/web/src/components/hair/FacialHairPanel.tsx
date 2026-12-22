import {BEARD_STYLE_NAMES, isBeardStyle} from '@exhuman/contracts'
import {call, useSend} from '~/components/inspector/calls'
import {ColorRow} from '~/components/inspector/ColorRow'
import {ControlGroup} from '~/components/inspector/ControlGroup'
import {humanize} from '~/components/inspector/numbers'
import {SelectRow} from '~/components/inspector/SelectRow'
import type {Touched} from '~/components/inspector/touched'
import {useAction} from '~/components/inspector/useAction'
import {ValueRow} from '~/components/inspector/ValueRow'
import {HAIR_SWATCHES, type HairParams} from './hair'

type Beard = NonNullable<HairParams['beard']>
type Stubble = NonNullable<HairParams['stubble']>

const ROWS = [
  {key: 'length', label: 'Length', unit: 'mm'},
  {key: 'mustacheLength', label: 'Mustache length', unit: 'mm'},
  {key: 'density', label: 'Density', unit: '%'},
  {key: 'curl', label: 'Curl', unit: '%'},
  {key: 'gray', label: 'Gray hairs', unit: '%'},
] as const

const ZONES: Readonly<Record<string, string>> = {soul: 'Soul patch'}

function StyleRow({beard, touched}: {readonly beard: Beard; readonly touched: Touched}) {
  const action = useAction('beard:style')
  return (
    <SelectRow
      id="beard.style"
      label="Beard"
      options={['none' as const, ...BEARD_STYLE_NAMES].map(id => ({id, label: humanize(id)}))}
      value={beard.style}
      disabled={action.pending !== undefined}
      problem={action.problem}
      touched={touched.at('beard.style')}
      onSelect={next => void action.run(call('beard.set', {style: isBeardStyle(next) ? next : 'none'}), next)}
    />
  )
}

function BeardRows({
  beard,
  hairColor,
  touched,
}: {
  readonly beard: Beard
  readonly hairColor: string | null
  readonly touched: Touched
}) {
  const send = useSend('beard')
  return (
    <>
      <ColorRow
        id="beard.color"
        label="Color"
        name="Beard color"
        value={beard.color === 'hair' ? hairColor : beard.color}
        swatches={HAIR_SWATCHES}
        reset={hairColor !== null ? {color: hairColor, label: 'Match the hair color'} : undefined}
        touched={touched.at('beard.color')}
        send={(next, coalesce) => send(call('beard.set', {color: next === hairColor ? 'hair' : next}), coalesce)}
      />
      {ROWS.map(({key, label, unit}) => (
        <ValueRow
          key={key}
          id={`beard.${key}`}
          label={label}
          name={`Beard ${label.toLowerCase()}`}
          unit={unit}
          value={beard[key]}
          min={beard.ranges[key][0]}
          max={beard.ranges[key][1]}
          step={1}
          touched={touched.at(`beard.${key}`)}
          send={(next, coalesce) => send(call('beard.set', {[key]: next}), coalesce)}
        />
      ))}
      {Object.entries(beard.zones ?? {}).map(([zone, value]) => (
        <ValueRow
          key={zone}
          id={`beard.${zone}`}
          label={ZONES[zone] ?? humanize(zone)}
          name={`Beard on the ${zone}`}
          unit="%"
          value={value}
          min={beard.ranges.zones[0]}
          max={beard.ranges.zones[1]}
          step={1}
          touched={touched.at(`beard.${zone}`)}
          send={(next, coalesce) => send(call('beard.set', {values: {[zone]: next}}), coalesce)}
        />
      ))}
    </>
  )
}

function StubbleRow({stubble, touched}: {readonly stubble: Stubble; readonly touched: Touched}) {
  const send = useSend('stubble')
  return (
    <ValueRow
      id="stubble.amount"
      label="Stubble"
      name="Stubble"
      unit="%"
      value={stubble.amount}
      min={stubble.range[0]}
      max={stubble.range[1]}
      step={1}
      touched={touched.at('stubble.amount')}
      send={(next, coalesce) => send(call('stubble.set', {amount: next}), coalesce)}
    />
  )
}

export function FacialHairPanel({params, touched}: {readonly params: HairParams; readonly touched: Touched}) {
  const {beard, stubble, color} = params
  if (beard === undefined || stubble === undefined) return null
  return (
    <ControlGroup
      title="Facial hair"
      meta={humanize(beard.style)}
      defaultOpen={false}
      touched={touched.under('beard.') ?? touched.under('stubble.')}
    >
      <StyleRow beard={beard} touched={touched} />
      {beard.style !== 'none' ? <BeardRows beard={beard} hairColor={color} touched={touched} /> : null}
      <StubbleRow stubble={stubble} touched={touched} />
    </ControlGroup>
  )
}
