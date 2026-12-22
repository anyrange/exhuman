// body.measure writes the CSV to a file when asked; the page computes it.
import {writeFile} from 'node:fs/promises'
import {isAbsolute, resolve} from 'node:path'
import type {Handlers} from './handler.ts'

export const bodyHandlers: Handlers = {
  async 'body.measure'(env, input) {
    const data = await env.engine(input)
    if (input.format === 'csv' && input.out) {
      const path = isAbsolute(input.out) ? input.out : resolve(env.cwd || process.cwd(), input.out)
      await writeFile(path, data.csv)
      env.services.files.add(path)
      return {path, rows: data.csv.trim().split('\n').length - 1}
    }
    return data
  },
}
