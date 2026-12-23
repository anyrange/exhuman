import {createHash} from 'node:crypto'
import {mkdtemp, realpath, rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {gzipSync} from 'node:zlib'
import * as Effect from 'effect/Effect'
import * as FetchHttpClient from 'effect/http/FetchHttpClient'
import type * as HttpClient from 'effect/http/HttpClient'
import * as Layer from 'effect/Layer'
import type {AssetRoots} from '../asset-roots.ts'
import * as Converters from '../services/Converters.ts'
import * as Decoder from '../services/Decoder.ts'
import * as Downloads from '../services/Downloads.ts'
import * as Installer from '../services/Installer.ts'
import * as PackageStore from '../services/PackageStore.ts'
import * as Python from '../services/Python.ts'
import type {NamedSource, Pin} from '../types.ts'

/** A folder that is gone when the test ends. */
export const temporaryFolder = Effect.acquireRelease(
  Effect.promise(async () => realpath(await mkdtemp(join(tmpdir(), 'exhuman-setup-test-')))),
  path => Effect.promise(() => rm(path, {recursive: true, force: true, maxRetries: 3})),
)

function assign(target: object, values: object) {
  for (const [key, value] of Object.entries(values))
    if (value === undefined) Reflect.deleteProperty(target, key)
    else Reflect.set(target, key, value)
}

/**
 * Changes a pin or the environment until the test ends, so synthetic bytes can stand in for a
 * publisher's. `undefined` removes a property.
 */
export const patched = (target: object, values: object) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      const before = Object.fromEntries(Object.keys(values).map(key => [key, Reflect.get(target, key) as unknown]))
      assign(target, values)
      return before
    }),
    before => Effect.sync(() => assign(target, before)),
  )

export const digest = (bytes: Uint8Array, algorithm = 'sha256') => createHash(algorithm).update(bytes).digest('hex')
export const pinOf = (bytes: Uint8Array): Pin => ({bytes: bytes.length, sha256: digest(bytes)})

/** Publisher files packed into one synthetic archive, as Epic's dependency server has them. */
export function publisherArchive(files: Readonly<Record<string, string>>) {
  const raw = Buffer.from(Object.values(files).join(''))
  const archive = gzipSync(raw)
  let offset = 0
  const sources = Object.entries(files).map(([name, text]): NamedSource => {
    const bytes = Buffer.from(text)
    const source = {
      name,
      path: 'Engine/' + name,
      pack: digest(raw, 'sha1'),
      remote: 'UnrealEngine-123',
      compressed: archive.length,
      expanded: raw.length,
      offset,
      ...pinOf(bytes),
    }
    offset += bytes.length
    return source
  })
  return {archive, sources}
}

export interface PublisherRequest {
  readonly url: string
  readonly headers: Readonly<Record<string, string>>
  readonly redirect: string | undefined
}

/** The real HTTP client with `answer` in place of the network, and every request it made. */
export function publisher(answer: (request: PublisherRequest) => Response | Promise<Response>) {
  const requests: PublisherRequest[] = []
  const send: typeof fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : String(input)
    const request = {url, headers: Object.fromEntries(new Headers(init?.headers)), redirect: init?.redirect}
    requests.push(request)
    return answer(request)
  }
  const client = FetchHttpClient.layer.pipe(Layer.provide(Layer.succeed(FetchHttpClient.Fetch, send)))
  return {requests, client}
}

/** A client for a test that must not reach any publisher. */
export const offline = publisher(({url}) => {
  throw Error('Unexpected request to ' + url)
}).client

export const downloadsWith = (client: Layer.Layer<HttpClient.HttpClient>) => Downloads.layer.pipe(Layer.provide(client))

/** The conversion tools on `roots`, with `client` in place of the publishers. */
export const toolsOn = (roots: AssetRoots, client: Layer.Layer<HttpClient.HttpClient>) =>
  Python.layer.pipe(
    Layer.provideMerge(Decoder.layer),
    Layer.provideMerge(downloadsWith(client)),
    Layer.provideMerge(PackageStore.layer(roots)),
  )

/** The real installer on `roots`, with `client` in place of the publishers. */
export const installerOn = (roots: AssetRoots, client: Layer.Layer<HttpClient.HttpClient>) =>
  Installer.layer.pipe(Layer.provide(Converters.layer), Layer.provideMerge(toolsOn(roots, client)))
