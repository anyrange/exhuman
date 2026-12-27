import {call, useSend} from '~/components/inspector/calls'
import {ControlGroup} from '~/components/inspector/ControlGroup'
import {OptionGrid} from '~/components/inspector/OptionGrid'
import type {useTouched} from '~/components/inspector/touched'
import {useAction} from '~/components/inspector/useAction'
import {ValueRow} from '~/components/inspector/ValueRow'
import type {SceneParams} from './lights'

const STYLE = 'look.style'
const SLIDERS = [
  {id: 'look.toonLines', key: 'lines', label: 'Ink lines', rest: 50},
  {id: 'look.toonShadow', key: 'shadow', label: 'Shadow tone', rest: 100},
] as const

const STYLES = [
  {id: 'realistic', label: 'Realistic', fill: 'radial-gradient(circle at 35% 30%, #f3c9b2, #a8664f 60%, #4d2a22)'},
  {id: 'toon', label: 'Toon', fill: 'linear-gradient(120deg, #f6cdb8 55%, #cf8f7e 55%)'},
] as const

type Slider = (typeof SLIDERS)[number]

function StyleSlider({
  slider: {id, key, label, rest},
  value,
  touched,
}: {
  readonly slider: Slider
  readonly value: number
  readonly touched: number | undefined
}) {
  const send = useSend(id)
  return (
    <ValueRow
      id={id}
      label={label}
      value={value}
      min={0}
      max={100}
      step={1}
      unit="%"
      rest={{value: rest}}
      touched={touched}
      send={(next, coalesce) => send(call('scene.style', {[key]: next}), coalesce)}
    />
  )
}

export function StylePanel({
  drawn,
  touched,
}: {
  readonly drawn: NonNullable<SceneParams['drawn']>
  readonly touched: ReturnType<typeof useTouched>
}) {
  const choose = useAction('scene:style')
  return (
    <ControlGroup
      title="Style"
      meta="how the character is drawn"
      touched={touched.at(STYLE, ...SLIDERS.map(({id}) => id))}
    >
      <OptionGrid
        id={STYLE}
        label="Style"
        columns={5}
        options={STYLES.map(({id, label, fill}) => ({
          id,
          label,
          picture: <span className="size-full" style={{background: fill}} />,
        }))}
        value={drawn.style}
        pending={choose.pending}
        problem={choose.problem}
        touched={touched.at(STYLE)}
        onSelect={style =>
          void choose.run(call('scene.style', {style: style === 'toon' ? 'toon' : 'realistic'}), style)
        }
      />
      {drawn.style === 'toon'
        ? SLIDERS.map(slider => (
            <StyleSlider key={slider.id} slider={slider} value={drawn[slider.key]} touched={touched.at(slider.id)} />
          ))
        : null}
    </ControlGroup>
  )
}
