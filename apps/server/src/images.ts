// Renders carry their PNG as base64 in the result, for MCP. Clients that did not ask for it never get it.
import * as Predicate from 'effect/Predicate'

/** A result without its PNG, and the PNG. */
export const takeImage = (result: Readonly<Record<string, unknown>>) => {
  const {imageBase64, ...output} = result
  return {output, image: Predicate.isString(imageBase64) ? Buffer.from(imageBase64, 'base64') : undefined}
}

/** The result of `command` without PNGs, also those of the steps of a `run` batch. */
export const withoutImages = (command: string, result: unknown): unknown => {
  if (!Predicate.isObject(result)) return result
  const {output} = takeImage({...result})
  if (command !== 'run' || !Array.isArray(output.results)) return output
  return {
    ...output,
    results: output.results.map((step: unknown) =>
      Predicate.hasProperty(step, 'result') && Predicate.isObject(step.result)
        ? {...step, result: takeImage({...step.result}).output}
        : step,
    ),
  }
}
