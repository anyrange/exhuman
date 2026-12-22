import {TYPE_FIT_RANGES, type WornGarment} from '@exhuman/contracts'
import {call, useSend} from '~/components/inspector/calls'
import {ColorRow} from '~/components/inspector/ColorRow'
import {Hint} from '~/components/inspector/Feedback'
import {humanize} from '~/components/inspector/numbers'
import {Segments} from '~/components/inspector/Segments'
import {SelectRow} from '~/components/inspector/SelectRow'
import {SwitchRow} from '~/components/inspector/SwitchRow'
import type {Touched} from '~/components/inspector/touched'
import {useAction} from '~/components/inspector/useAction'
import {ValueRow} from '~/components/inspector/ValueRow'
import {
  DYES,
  fitControls,
  fitNote,
  fitStatus,
  regionColor,
  regionFabric,
  regionLabel,
  type FitSwitch,
  type Wardrobe,
} from './clothing'

export interface GarmentEditorProps {
  readonly item: WornGarment
  readonly shown: boolean
  readonly touched: Touched
  readonly fabrics: ReadonlyArray<string>
  readonly ranges: Wardrobe['fitRanges']
  readonly region: string | undefined
  readonly onRegion: (region: string) => void
}

type RegionProps = Omit<GarmentEditorProps, 'region' | 'onRegion'> & {readonly region: string}

function FabricRow({item, region, touched, fabrics}: RegionProps) {
  const id = `${item.id}/${region}/fabric`
  const action = useAction(id)
  const fabric = regionFabric(item, region)
  if (fabric === null) return null
  const ids = fabrics.includes(fabric) ? fabrics : [fabric, ...fabrics]
  return (
    <SelectRow
      id={id}
      label="Fabric"
      options={ids.map(entry => ({id: entry, label: humanize(entry)}))}
      value={fabric}
      disabled={action.pending !== undefined}
      problem={action.problem}
      touched={touched.at(id)}
      onSelect={next => void action.run(call('clothing.fit', {garment: item.id, region, fabric: next}), next)}
    />
  )
}

function FitToggle({control, item, region, touched}: RegionProps & {readonly control: FitSwitch}) {
  const id = `${item.id}/${region}/fit.${control.key}`
  const action = useAction(id)
  return (
    <SwitchRow
      id={id}
      label={control.label}
      checked={control.value}
      disabled={action.pending !== undefined}
      problem={action.problem}
      touched={touched.at(id)}
      onChange={next =>
        void action.run(call('clothing.fit', {garment: item.id, region, values: {[control.key]: next}}))
      }
    />
  )
}

function RegionControls(props: RegionProps) {
  const {item, region, touched, ranges} = props
  const site = `${item.id}/${region}`
  const send = useSend(site)
  const {sliders, switches} = fitControls(item.detail?.[region]?.fit ?? {}, {
    ...ranges,
    ...TYPE_FIT_RANGES[item.type],
  })
  return (
    <>
      <ColorRow
        id={`${site}/color`}
        label="Dye"
        name={`${item.name} dye`}
        value={regionColor(item, region)}
        swatches={DYES}
        touched={touched.at(`${site}/color`)}
        send={(color, coalesce) => send(call('clothing.dye', {garment: item.id, color, region}), coalesce)}
      />
      <FabricRow {...props} />
      {switches.map(control => (
        <FitToggle key={control.key} {...props} control={control} />
      ))}
      {sliders.map(({key, label, unit, value, min, max, step, neutral}) => (
        <ValueRow
          key={key}
          id={`${site}/fit.${key}`}
          label={label}
          name={`${item.name} ${label.toLowerCase()}`}
          unit={unit}
          value={value}
          min={min}
          max={max}
          step={step}
          rest={
            neutral === undefined
              ? undefined
              : {value: neutral, label: `Reset ${label.toLowerCase()} to ${neutral}${unit}`}
          }
          touched={touched.at(`${site}/fit.${key}`)}
          send={(next, coalesce) =>
            send(call('clothing.fit', {garment: item.id, region, values: {[key]: next}}), coalesce)
          }
        />
      ))}
      {sliders.length + switches.length === 0 ? (
        <Hint>This part has no fit of its own. It follows the rest of the garment.</Hint>
      ) : null}
    </>
  )
}

export function GarmentEditor({region: picked, onRegion, ...props}: GarmentEditorProps) {
  const {item, shown} = props
  const note = fitNote(fitStatus(item, shown))
  const region =
    picked !== undefined && item.regions.includes(picked)
      ? picked
      : item.regions.includes('whole')
        ? 'whole'
        : (item.regions[0] ?? 'whole')
  return (
    <div className="flex flex-col pt-1">
      {item.regions.length > 1 ? (
        <div className="pb-1">
          <Segments
            label={`Part of ${item.name}`}
            segments={item.regions.map(entry => ({
              id: entry,
              label: regionLabel(entry),
              swatch: regionColor(item, entry),
            }))}
            value={region}
            wrap
            onSelect={onRegion}
          />
        </div>
      ) : null}
      <RegionControls key={region} {...props} region={region} />
      {note !== undefined ? <Hint>{note}</Hint> : null}
    </div>
  )
}
