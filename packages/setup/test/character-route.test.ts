import {once} from 'node:events'
import {readdir} from 'node:fs/promises'
import {createServer} from 'node:http'
import type {AddressInfo} from 'node:net'
import {expect, it} from '@effect/vitest'
import * as Effect from 'effect/Effect'
import {characterBase} from '../character-catalog.ts'
import {characterRoute} from '../character-route.ts'
import {temporaryFolder} from './support.ts'

it.live('the status route only reads and refuses other origins', () =>
  Effect.gen(function* () {
    const root = yield* temporaryFolder
    const handler = characterRoute({packages: root, pack: root})
    const server = yield* Effect.acquireRelease(
      Effect.sync(() =>
        createServer((request, response) => {
          void handler(request, response, () => response.writeHead(404).end())
        }).listen(0, '127.0.0.1'),
      ),
      started =>
        Effect.sync(() => {
          started.close()
          started.closeAllConnections()
        }),
    )
    yield* Effect.promise(() => once(server, 'listening'))
    const origin = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
    const url = origin + characterBase
    const status = (path: string, init?: RequestInit) => Effect.promise(async () => (await fetch(path, init)).status)

    const answer = yield* Effect.promise(async () => (await fetch(url)).json())
    expect(answer).toEqual({present: [], installed: []})
    expect(yield* status(url, {headers: {origin: 'https://example.org'}})).toBe(403)
    expect(yield* status(url, {method: 'POST', headers: {origin}})).toBe(405)
    expect(yield* status(url + '/maps', {method: 'POST', headers: {origin}})).toBe(404)
    expect(yield* status(url + '?url=external')).toBe(404)
    expect(yield* Effect.promise(() => readdir(root))).toEqual([])
  }),
)
