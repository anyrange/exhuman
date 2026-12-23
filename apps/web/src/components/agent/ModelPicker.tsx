import {useAtom} from '@effect/atom-react'
import type {CommandOutput} from '@exhuman/contracts'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '~/components/ui/select'
import {modelChoiceAtom} from '~/state/agents'
import {runningOn} from './models'

export type Models = CommandOutput<'agent.models'>

/** Which model works, and how hard it thinks. */
export function ModelPicker({models, before}: {readonly models: Models; readonly before?: string | undefined}) {
  const [choice, setChoice] = useAtom(modelChoiceAtom)
  const ready = models.harnesses.filter(harness => harness.ready)
  const now = runningOn(models.harnesses, choice, before, models.model)
  if (now === undefined) return null
  return (
    <>
      <Select
        items={[
          {value: now.id, label: now.name},
          ...ready.flatMap(({models: all}) => all.map(({id, name}) => ({value: id, label: name}))),
        ]}
        value={now.id}
        onValueChange={model => {
          if (model !== null) setChoice({model})
        }}
      >
        <SelectTrigger size="sm" aria-label="Model" className="min-w-0 shrink">
          <SelectValue />
        </SelectTrigger>
        <SelectContent alignItemWithTrigger={false} align="start" className="w-auto min-w-44">
          {ready.map(harness => (
            <SelectGroup key={harness.id}>
              <SelectLabel>{harness.name}</SelectLabel>
              {harness.models.map(model => (
                <SelectItem key={model.id} value={model.id}>
                  {model.name}
                </SelectItem>
              ))}
            </SelectGroup>
          ))}
        </SelectContent>
      </Select>
      {now.efforts.length === 0 ? null : (
        <Select
          items={now.efforts.map(({id, label}) => ({value: id, label}))}
          value={now.effort ?? null}
          onValueChange={effort => {
            if (effort !== null) setChoice({model: now.id, effort})
          }}
        >
          <SelectTrigger size="sm" aria-label="How hard it thinks" title="How hard it thinks" className="shrink-0">
            <SelectValue placeholder="Effort" />
          </SelectTrigger>
          <SelectContent alignItemWithTrigger={false} align="start" className="w-auto">
            <SelectGroup>
              <SelectLabel>How hard it thinks</SelectLabel>
              {now.efforts.map(({id, label}) => (
                <SelectItem key={id} value={id}>
                  {label}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      )}
    </>
  )
}
