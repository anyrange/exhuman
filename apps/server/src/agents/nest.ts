// Nest with the agents of exhuman. Only NestHost loads this module: it brings Nest and SQLite with it.
import {mkdir, readFile} from 'node:fs/promises'
import {basename} from 'node:path'
import * as NodeServices from '@effect/platform-node/NodeServices'
import * as NestEffect from '@anyrange/nest/effect'
import {sqlite} from '@anyrange/nest/storage/sqlite'
import * as Context from 'effect/Context'
import * as Deferred from 'effect/Deferred'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as FetchHttpClient from 'effect/http/FetchHttpClient'
import {paths} from '../paths.ts'
import * as crew from './crew.ts'
import type * as Desk from './Desk.ts'
import {recreate, type Keep} from './Recreate.ts'
import {toolkit} from './toolkit.ts'

/** Agents at work at once: a talk still gets its turn beside two recreations. */
const RUNS = 6

/** Puts a picture into Nest's store. The same bytes have the same id. */
export const keepIn =
  (nest: NestEffect.Nest['Service']): Keep =>
  path =>
    Effect.flatMap(
      Effect.tryPromise(() => readFile(path)),
      bytes => Effect.map(nest.attachments.put({bytes, name: basename(path)}), ({id}) => id),
    )

export const build = (desk: Desk.Desk['Service'], file: string, harnesses: NestEffect.Options['harnesses']) =>
  Effect.gen(function* () {
    const cwd = paths().agents
    yield* Effect.promise(() => mkdir(cwd, {recursive: true, mode: 0o700}))
    // The job is given to Nest before there is a Nest to keep its pictures.
    const keeper = yield* Deferred.make<Keep>()
    const keep: Keep = path => Effect.flatMap(Deferred.await(keeper), put => put(path))
    const context = yield* Layer.build(
      NestEffect.layer({
        storage: sqlite(file),
        cwd,
        agents: [crew.artist, crew.student, crew.critic, recreate(desk, keep)],
        toolkits: [toolkit(desk)],
        maxConcurrentRuns: RUNS,
        // Making a face is one turn of many renders.
        turnTimeout: '2 hours',
        ...(harnesses === undefined ? {} : {harnesses}),
      }).pipe(Layer.provide(Layer.mergeAll(NodeServices.layer, FetchHttpClient.layer))),
    )
    const nest = Context.get(context, NestEffect.Nest)
    yield* Deferred.succeed(keeper, keepIn(nest))
    return nest
  })
