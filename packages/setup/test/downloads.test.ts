import {once} from 'node:events'
import {mkdir, readFile, readdir, stat, symlink, writeFile} from 'node:fs/promises'
import {createServer} from 'node:http'
import type {AddressInfo} from 'node:net'
import {join} from 'node:path'
import {describe, expect, it} from '@effect/vitest'
import * as Deferred from 'effect/Deferred'
import * as Effect from 'effect/Effect'
import * as Fiber from 'effect/Fiber'
import * as TestClock from 'effect/testing/TestClock'
import {revision, sourceHost} from '../character-catalog.ts'
import * as Downloads from '../services/Downloads.ts'
import type {NamedSource} from '../types.ts'
import {digest, downloadsWith, pinOf, publisher, publisherArchive, temporaryFolder} from './support.ts'

const {archive, sources} = publisherArchive({a: 'abc', b: '0123456789'})
const [a, b] = sources as [NamedSource, NamedSource]
const quiet = () => {}
const list = (folder: string) => Effect.promise(async () => (await readdir(folder)).toSorted())
const text = (path: string | undefined) => Effect.promise(() => readFile(path ?? '', 'utf8'))
const write = (path: string, data: string | Uint8Array) => Effect.promise(() => writeFile(path, data))
const body = (bytes: Buffer) => new Uint8Array(bytes)

const fetchSources = (cache: string, items: readonly NamedSource[], from: ReturnType<typeof publisher>) =>
  Effect.flatMap(Downloads.Downloads, downloads => downloads.sources(cache, items, quiet)).pipe(
    Effect.provide(downloadsWith(from.client)),
  )

/** What a server that supports ranges answers. */
const ranged = (whole: Buffer) =>
  publisher(({headers}) => {
    const range = /^bytes=(\d+)-(\d+)$/.exec(headers.range ?? '')
    if (!range) return new Response(body(whole))
    const [from, to] = [Number(range[1]), Number(range[2])]
    return new Response(body(whole.subarray(from, to + 1)), {
      status: 206,
      headers: {'content-range': `bytes ${from}-${to}/${whole.length}`},
    })
  })

/** Sends some bytes and then nothing, until the request is given up. */
const stalling = (bytes: Buffer) =>
  publisher(() => new Response(new ReadableStream({start: controller => controller.enqueue(body(bytes))})))

describe('sources', () => {
  it.effect('one archive serves all its members, and only verified members stay in the cache', () =>
    Effect.gen(function* () {
      const cache = yield* temporaryFolder
      const epic = publisher(() => new Response(body(archive), {headers: {'content-length': String(archive.length)}}))
      const paths = yield* fetchSources(cache, sources, epic)
      expect(yield* text(paths.a)).toBe('abc')
      expect(yield* text(paths.b)).toBe('0123456789')
      expect(yield* list(cache)).toEqual([a.sha256, b.sha256].toSorted())

      yield* fetchSources(cache, sources, epic)
      expect(epic.requests).toHaveLength(1)

      // Another file of the same size is not the pinned file.
      yield* write(paths.a ?? '', 'bad')
      yield* fetchSources(cache, sources, epic)
      expect(epic.requests).toHaveLength(2)
      expect(yield* text(paths.a)).toBe('abc')
    }),
  )

  it.effect('asks only the pinned address, follows nothing and sends no trace', () =>
    Effect.gen(function* () {
      const cache = yield* temporaryFolder
      const epic = publisher(({url}) => new Response(url.startsWith(sourceHost) ? body(archive) : 'abc'))
      const direct = {...a, direct: true, path: 'Engine/Example/Test File.h', compressed: 3, pack: 'c'.repeat(40)}
      yield* fetchSources(cache, [b, direct], epic).pipe(Effect.withSpan('traced'))
      expect(epic.requests).toEqual([
        {url: `${sourceHost}/UnrealEngine-123/${b.pack}`, headers: {'accept-encoding': 'identity'}, redirect: 'manual'},
        {
          url: `https://raw.githubusercontent.com/UnrealEngine/UnrealEngine/${revision}/Engine/Example/Test%20File.h`,
          headers: {'accept-encoding': 'identity'},
          redirect: 'manual',
        },
      ])
    }),
  )

  it.effect.skipIf(process.platform === 'win32')('keeps the cache private', () =>
    Effect.gen(function* () {
      const cache = yield* temporaryFolder
      const paths = yield* fetchSources(cache, [a], ranged(archive))
      expect((yield* Effect.promise(() => stat(paths.a ?? ''))).mode & 0o777).toBe(0o600)
    }),
  )

  it.effect.each([
    ['another member', [a, {...b, sha256: 'a'.repeat(64)}], archive, 'digest'],
    ['another archive', [{...a, pack: '0'.repeat(40)}], archive, 'archive'],
    ['a damaged archive', [a], Buffer.alloc(archive.length), 'archive'],
    ['too many bytes', [a], Buffer.concat([archive, archive]), 'oversized'],
  ] as const)('refuses %s and leaves nothing behind', ([, items, bytes, reason]) =>
    Effect.gen(function* () {
      const cache = yield* temporaryFolder
      const error = yield* Effect.flip(
        fetchSources(
          cache,
          items,
          publisher(() => new Response(body(bytes))),
        ),
      )
      expect(error).toMatchObject({_tag: 'DownloadError', reason})
      expect(yield* list(cache)).toEqual([])
    }),
  )

  it.effect.each([404, 206, 304])('refuses HTTP %i for a whole file', status =>
    Effect.gen(function* () {
      const cache = yield* temporaryFolder
      const epic = publisher(() => new Response(status === 304 ? null : body(archive), {status}))
      const error = yield* Effect.flip(fetchSources(cache, [a], epic))
      expect(error).toMatchObject({reason: 'response', status, file: 'a'})
      expect(yield* list(cache)).toEqual([])
    }),
  )
})

describe('an interrupted download', () => {
  const part = a.pack + '.part'

  it.effect('continues where it stopped', () =>
    Effect.gen(function* () {
      const cache = yield* temporaryFolder
      const ended = yield* Effect.flip(
        fetchSources(
          cache,
          sources,
          publisher(() => new Response(body(archive.subarray(0, 9)))),
        ),
      )
      expect(ended).toMatchObject({reason: 'incomplete'})
      expect(yield* list(cache)).toEqual([part])

      const epic = ranged(archive)
      const paths = yield* fetchSources(cache, sources, epic)
      expect(epic.requests.map(({headers}) => headers.range)).toEqual([`bytes=9-${archive.length - 1}`])
      expect(yield* text(paths.b)).toBe('0123456789')
      expect(yield* list(cache)).not.toContain(part)
    }),
  )

  it.live('continues over a real connection that broke', () =>
    Effect.gen(function* () {
      const folder = yield* temporaryFolder
      const whole = Buffer.from('synthetic publisher file '.repeat(20000))
      const ranges: (string | undefined)[] = []
      const server = yield* Effect.acquireRelease(
        Effect.promise(async () => {
          const started = createServer((request, response) => {
            ranges.push(request.headers.range)
            const from = Number(/^bytes=(\d+)-/.exec(request.headers.range ?? '')?.[1] ?? 0)
            response.writeHead(from ? 206 : 200, {
              'content-length': whole.length - from,
              ...(from ? {'content-range': `bytes ${from}-${whole.length - 1}/${whole.length}`} : {}),
            })
            if (from) response.end(whole.subarray(from))
            else response.write(whole.subarray(0, 100_000), () => setTimeout(() => response.destroy(), 50))
          }).listen(0, '127.0.0.1')
          await once(started, 'listening')
          return started
        }),
        started =>
          Effect.sync(() => {
            started.close()
            started.closeAllConnections()
          }),
      )
      const {port} = server.address() as AddressInfo
      const {client} = publisher(({headers}) => fetch(`http://127.0.0.1:${port}/file`, {headers}))
      const source = {file: 'file', url: 'https://example.org/file', bytes: whole.length, minutes: 1}
      const partial = join(folder, 'file.part')
      const receive = Effect.flatMap(Downloads.Downloads, downloads =>
        downloads.receive(source, {partial, accept: bytes => Effect.succeed(digest(bytes))}),
      ).pipe(Effect.provide(downloadsWith(client)))

      expect(yield* Effect.flip(receive)).toMatchObject({reason: 'unreachable'})
      const {size} = yield* Effect.promise(() => stat(partial))
      expect(size).toBeGreaterThan(0)
      expect(yield* receive).toBe(digest(whole))
      expect(ranges).toEqual([undefined, `bytes=${size}-${whole.length - 1}`])
      expect(yield* list(folder)).toEqual([])
    }),
  )

  it.effect('starts again when the server ignores ranges', () =>
    Effect.gen(function* () {
      const cache = yield* temporaryFolder
      yield* write(join(cache, part), 'some other bytes')
      const paths = yield* fetchSources(
        cache,
        sources,
        publisher(() => new Response(body(archive))),
      )
      expect(yield* text(paths.a)).toBe('abc')
    }),
  )

  it.effect('that kept wrong bytes fails once and is clean the next time', () =>
    Effect.gen(function* () {
      const cache = yield* temporaryFolder
      yield* write(join(cache, part), Buffer.alloc(9))
      expect(yield* Effect.flip(fetchSources(cache, sources, ranged(archive)))).toMatchObject({reason: 'archive'})
      expect(yield* list(cache)).toEqual([])
      yield* fetchSources(cache, sources, ranged(archive))
    }),
  )

  it.effect.each([403, 429, 503])('keeps its bytes when the server answers HTTP %i', status =>
    Effect.gen(function* () {
      const cache = yield* temporaryFolder
      yield* write(join(cache, part), archive.subarray(0, 9))
      const busy = publisher(() => new Response('later', {status}))
      expect(yield* Effect.flip(fetchSources(cache, sources, busy))).toMatchObject({reason: 'response', status})
      expect(yield* list(cache)).toEqual([part])
      expect(yield* text((yield* fetchSources(cache, sources, ranged(archive))).a)).toBe('abc')
    }),
  )

  it.effect('starts again after HTTP 416', () =>
    Effect.gen(function* () {
      const cache = yield* temporaryFolder
      yield* write(join(cache, part), archive.subarray(0, 9))
      const refused = publisher(() => new Response(null, {status: 416}))
      expect(yield* Effect.flip(fetchSources(cache, sources, refused))).toMatchObject({reason: 'response', status: 416})
      expect(yield* list(cache)).toEqual([])
    }),
  )

  it.effect('refuses a range of another file', () =>
    Effect.gen(function* () {
      const cache = yield* temporaryFolder
      yield* write(join(cache, part), archive.subarray(0, 9))
      const other = publisher(
        () => new Response(body(archive.subarray(9)), {status: 206, headers: {'content-range': 'bytes 9-99/100'}}),
      )
      expect(yield* Effect.flip(fetchSources(cache, sources, other))).toMatchObject({reason: 'response', status: 206})
    }),
  )

  it.effect('keeps its bytes when it is cancelled', () =>
    Effect.gen(function* () {
      const cache = yield* temporaryFolder
      const arrived = yield* Deferred.make<void>()
      const running = yield* Effect.flatMap(Downloads.Downloads, downloads =>
        downloads.sources(cache, sources, ({bytes}) => {
          if (bytes) Deferred.doneUnsafe(arrived, Effect.void)
        }),
      ).pipe(Effect.provide(downloadsWith(stalling(archive.subarray(0, 9)).client)), Effect.forkChild)
      yield* Deferred.await(arrived)
      yield* Fiber.interrupt(running)
      expect(yield* list(cache)).toEqual([part])
      expect(yield* Effect.promise(() => readFile(join(cache, part)))).toEqual(archive.subarray(0, 9))
    }),
  )

  it.effect('keeps its bytes when it takes too long', () =>
    Effect.gen(function* () {
      const cache = yield* temporaryFolder
      const arrived = yield* Deferred.make<void>()
      const running = yield* Effect.flatMap(Downloads.Downloads, downloads =>
        downloads.sources(cache, sources, ({bytes}) => {
          if (bytes) Deferred.doneUnsafe(arrived, Effect.void)
        }),
      ).pipe(Effect.provide(downloadsWith(stalling(archive.subarray(0, 9)).client)), Effect.flip, Effect.forkChild)
      yield* Deferred.await(arrived)
      yield* TestClock.adjust('10 minutes')
      expect(yield* Fiber.join(running)).toMatchObject({reason: 'timeout'})
      expect(yield* list(cache)).toEqual([part])
    }),
  )

  it.effect('never writes through a link', () =>
    Effect.gen(function* () {
      const cache = yield* temporaryFolder
      const outside = join(yield* temporaryFolder, 'file')
      yield* write(outside, 'untouched')
      yield* Effect.promise(() => symlink(outside, join(cache, part)))
      expect(yield* Effect.flip(fetchSources(cache, sources, ranged(archive)))).toMatchObject({reason: 'disk'})
      expect(yield* text(outside)).toBe('untouched')
    }),
  )
})

describe('redirects', () => {
  const bytes = Buffer.from('release')
  const get = (location: string, redirects?: string) =>
    Effect.gen(function* () {
      const folder = yield* temporaryFolder
      const host = publisher(({url}) =>
        url === 'https://example.org/file'
          ? new Response(null, {status: 302, headers: {location}})
          : new Response(body(bytes)),
      )
      const source = {file: 'file', url: 'https://example.org/file', bytes: bytes.length, minutes: 1, redirects}
      const result = yield* Effect.flatMap(Downloads.Downloads, downloads =>
        downloads.receive(source, {
          partial: join(folder, 'part'),
          accept: received => Effect.succeed(Downloads.matches(received, pinOf(bytes))),
        }),
      ).pipe(Effect.provide(downloadsWith(host.client)), Effect.result)
      return {result, asked: host.requests.map(({url}) => url).slice(1)}
    })

  it.effect.each(['https://cdn.files.example/x', 'https://files.example/x', '/moved'])('follows %s', location =>
    Effect.gen(function* () {
      const {result, asked} = yield* get(location, 'files.example')
      expect(result).toMatchObject({_tag: 'Success', success: true})
      expect(asked).toHaveLength(1)
    }),
  )

  it.effect.each([
    ['https://cdn.files.example/x', undefined],
    ['https://other.example/x', 'files.example'],
    ['https://notfiles.example/x', 'files.example'],
    ['http://cdn.files.example/x', 'files.example'],
    ['https://user:key@cdn.files.example/x', 'files.example'],
    ['https://cdn.files.example:8443/x', 'files.example'],
  ] as const)('refuses %s when it may go to %s', ([location, redirects]) =>
    Effect.gen(function* () {
      const {result, asked} = yield* get(location, redirects)
      expect(result).toMatchObject({_tag: 'Failure', failure: {reason: 'redirect'}})
      expect(asked).toEqual([])
    }),
  )
})

it.effect('a folder in place of the partial file is an error, not a crash', () =>
  Effect.gen(function* () {
    const cache = yield* temporaryFolder
    yield* Effect.promise(() => mkdir(join(cache, a.pack + '.part')))
    expect(yield* Effect.flip(fetchSources(cache, sources, ranged(archive)))).toMatchObject({reason: 'disk'})
  }),
)
