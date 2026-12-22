// body.measure writes the CSV to a file when asked; the page computes it.
import * as Effect from 'effect/Effect'
import * as Files from '../services/Files.ts'
import type {SessionHandlers} from './handler.ts'

export const bodyHandlers: SessionHandlers = {
  'body.measure': ({engine, cwd}, input) =>
    Effect.gen(function* () {
      const report = yield* engine(input)
      if (input.format !== 'csv' || input.out === undefined) return report
      const path = Files.absolute(input.out, cwd)
      yield* (yield* Files.Files).write(path, report.csv)
      return {path, rows: report.csv.trim().split('\n').length - 1}
    }),
}
