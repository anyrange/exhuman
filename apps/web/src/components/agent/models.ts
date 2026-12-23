import type {AgentHarness, AgentModel} from '@exhuman/contracts'
import type {ModelChoice} from '~/state/agents'

export interface Running {
  readonly id: string
  readonly name: string
  readonly efforts: AgentModel['efforts']
  readonly effort: string | undefined
}

/**
 * What the next message runs on: what the person chose when it can still run, else what the conversation
 * ran on, else what the daemon takes by itself.
 */
export const runningOn = (
  harnesses: ReadonlyArray<AgentHarness>,
  choice: ModelChoice,
  before: string | undefined,
  fallback: string | null,
): Running | undefined => {
  const models = harnesses.flatMap(harness => (harness.ready ? harness.models : []))
  const known = (id: string | null | undefined) => models.find(model => model.id === id)
  const id = known(choice.model)?.id ?? before ?? fallback
  if (id === null) return undefined
  const model = known(id)
  const chosen = model?.id === choice.model ? choice.effort : undefined
  return {
    id,
    name: model?.name ?? id.split('/').at(-1) ?? id,
    efforts: model?.efforts ?? [],
    effort: model?.efforts.find(one => one.id === chosen)?.id ?? model?.effort,
  }
}

/** Only what the person chose, for a command: the daemon knows the rest. */
export const chosenFor = (harnesses: ReadonlyArray<AgentHarness>, choice: ModelChoice): ModelChoice => {
  const model = harnesses.flatMap(harness => (harness.ready ? harness.models : [])).find(({id}) => id === choice.model)
  if (model === undefined) return {}
  const effort = model.efforts.find(({id}) => id === choice.effort)?.id
  return {model: model.id, ...(effort === undefined ? {} : {effort})}
}
