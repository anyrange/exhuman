import type {DigitParams, DigitState, Side} from '@exhuman/contracts'
import {useState} from 'react'
import {digitId, setKeys, type Digits, type DigitsCommand} from '~/components/digits/digits'
import {DigitRow} from '~/components/digits/DigitRow'
import {call} from '~/components/inspector/calls'
import {ControlGroup} from '~/components/inspector/ControlGroup'
import {OptionGrid} from '~/components/inspector/OptionGrid'
import {SidePicker} from '~/components/inspector/Segments'
import type {Touched} from '~/components/inspector/touched'
import {useAction} from '~/components/inspector/useAction'
import {activePreset, NEUTRAL} from './state'

const groupsOf = (controls: ReadonlyArray<DigitState>) => [...new Set(controls.map(control => control.group))]

const keysOf = (controls: ReadonlyArray<DigitState>) => controls.map(control => control.key)

export function DigitsPanel({
  title,
  command,
  params: {controls, presets},
  digits,
  defaultOpen,
  touched,
}: {
  readonly title: 'Hands' | 'Feet'
  readonly command: DigitsCommand
  readonly params: DigitParams
  readonly digits: Digits
  readonly defaultOpen: boolean
  readonly touched: Touched
}) {
  const [side, setSide] = useState<Side>('both')
  const preset = useAction(`${command}:preset`)
  const overall = activePreset(digits, 'both', controls, presets)
  const left = activePreset(digits, 'left', controls, presets)
  const right = activePreset(digits, 'right', controls, presets)
  const nameOf = (id: string) => presets.find(entry => entry.id === id)?.label ?? 'Neutral'
  const set = setKeys(digits, 'both', keysOf(controls)).length
  const neutral = Object.fromEntries(controls.map(control => [control.key, 0]))
  const touchedIn = (members: ReadonlyArray<DigitState>) => touched.at(...keysOf(members).map(digitId))
  const summary =
    overall !== undefined
      ? nameOf(overall)
      : left !== undefined && right !== undefined
        ? `left ${nameOf(left).toLowerCase()}, right ${nameOf(right).toLowerCase()}`
        : `${set} control${set === 1 ? '' : 's'} set`

  return (
    <ControlGroup title={title} meta={summary} defaultOpen={defaultOpen} touched={touchedIn(controls)}>
      <div className="flex flex-col gap-1.5 pb-1" data-digits={command}>
        <SidePicker label={`${title} side`} side={side} fill onSide={setSide} />
        <OptionGrid
          label={`${title} preset`}
          options={[{id: NEUTRAL, label: 'Neutral'}, ...presets.map(({id, label}) => ({id, label}))]}
          value={activePreset(digits, side, controls, presets)}
          pending={preset.pending}
          problem={preset.problem}
          onSelect={id =>
            void preset.run(call(command, id === NEUTRAL ? {values: neutral, side} : {preset: id, side}), id)
          }
        />
      </div>
      {groupsOf(controls).map((group, index) => {
        const members = controls.filter(control => control.group === group)
        const count = setKeys(digits, side, keysOf(members)).length
        return (
          <ControlGroup
            key={group}
            level="row"
            context={title}
            title={group}
            meta={count > 0 ? `${count} set` : undefined}
            defaultOpen={index === 0}
            touched={touchedIn(members)}
          >
            {members.map(control => (
              <DigitRow
                key={`${control.key}.${side}`}
                command={command}
                kind="pose"
                control={control}
                digits={digits}
                side={side}
                touched={touched.at(digitId(control.key))}
              />
            ))}
          </ControlGroup>
        )
      })}
    </ControlGroup>
  )
}
