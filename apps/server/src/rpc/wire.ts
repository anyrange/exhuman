import * as Schema from 'effect/Schema'

/**
 * What a client of the HTTP API would read: the value after JSON, so keys that are `undefined` are
 * gone. The contract's optional keys mean "absent", never "undefined".
 */
export const jsonValue = (value: unknown): unknown => (value === undefined ? null : JSON.parse(JSON.stringify(value)))

/** Read a daemon value as the contract describes it. Fails when the two disagree. */
export const decodeWire = <S extends Schema.Codec<unknown, unknown>>(schema: S) => {
  const decode = Schema.decodeUnknownEffect(schema)
  return (value: unknown) => decode(jsonValue(value))
}
