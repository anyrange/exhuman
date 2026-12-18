import {call, useSend} from '~/components/inspector/calls'
import {ColorRow} from '~/components/inspector/ColorRow'
import {ControlGroup} from '~/components/inspector/ControlGroup'
import {ResetButton} from '~/components/inspector/ControlRow'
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
    <ControlGroup title="Color" touched={touched.at('color', 'rootColor')} problem={plain.problem}>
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
    </ControlGroup>
  )
}
