import {call, useSend} from '~/components/inspector/calls'
import {ColorRow} from '~/components/inspector/ColorRow'
import {ControlGroup} from '~/components/inspector/ControlGroup'
import {ResetButton} from '~/components/inspector/ControlRow'
import {ValueRow} from '~/components/inspector/ValueRow'
import type {Touched} from '~/components/inspector/touched'
import {useAction} from '~/components/inspector/useAction'
import {HAIR_SWATCHES, type HairParams} from './hair'

export function ColorPanel({
  params,
  color,
  touched,
}: {
  readonly params: HairParams
  readonly color: string
  readonly touched: Touched
}) {
  const send = useSend('hair:color')
  const plain = useAction('hair:root-color')
  return (
    <ControlGroup
      title="Color"
      touched={touched.at('color', 'rootColor', 'rootLength', 'accent', 'streaks')}
      problem={plain.problem}
    >
      <ColorRow
        id="color"
        label="Hair"
        name="Hair color"
        value={color}
        swatches={HAIR_SWATCHES}
        touched={touched.at('color')}
        send={(next, coalesce) => send(call('hair.color', {color: next}), coalesce)}
      />
      {params.groom.length > 0 ? (
        <ColorRow
          id="rootColor"
          label="Roots"
          name="Root color"
          value={params.rootColor}
          unset="default"
          swatches={HAIR_SWATCHES}
          action={
            params.rootColor === null ? undefined : (
              <ResetButton
                label="Remove the root color"
                run={() => void plain.run(call('hair.color', {color, rootColor: 'none'}))}
              />
            )
          }
          touched={touched.at('rootColor')}
          send={(rootColor, coalesce) => send(call('hair.color', {color, rootColor}), coalesce)}
        />
      ) : null}
      {params.rootLength === null ? null : (
        <ValueRow
          id="rootLength"
          label="Root length"
          unit=" mm"
          value={params.rootLength}
          min={0}
          max={120}
          step={1}
          rest={{value: 20}}
          touched={touched.at('rootLength')}
          send={(rootLength, coalesce) => send(call('hair.color', {color, rootLength}), coalesce)}
        />
      )}
      {params.groom.length > 0 ? (
        <>
          <ColorRow
            id="accent"
            label="Streaks"
            name="Streak color"
            value={params.accent}
            unset="default"
            swatches={HAIR_SWATCHES}
            touched={touched.at('accent')}
            send={(accent, coalesce) =>
              send(call('hair.color', {color, accent, streaks: params.streaks || 40}), coalesce)
            }
          />
          <ValueRow
            id="streaks"
            label="Streaked locks"
            unit="%"
            value={params.streaks}
            min={0}
            max={100}
            step={1}
            rest={{value: 0}}
            touched={touched.at('streaks')}
            send={(streaks, coalesce) => send(call('hair.color', {color, streaks}), coalesce)}
          />
        </>
      ) : null}
    </ControlGroup>
  )
}
