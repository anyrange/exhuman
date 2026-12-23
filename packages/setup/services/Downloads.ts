import {createHash, randomUUID} from 'node:crypto'
import {constants} from 'node:fs'
import {type FileHandle, lstat, open, readFile, rename, rm} from 'node:fs/promises'
import {join} from 'node:path'
import {promisify} from 'node:util'
import {gunzip} from 'node:zlib'
import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Exit from 'effect/Exit'
import * as FetchHttpClient from 'effect/http/FetchHttpClient'
import * as HttpClient from 'effect/http/HttpClient'
import * as HttpClientRequest from 'effect/http/HttpClientRequest'
import * as Layer from 'effect/Layer'
import * as Schema from 'effect/Schema'
import * as Stream from 'effect/Stream'
import {characterSourceUrl} from '../character-catalog.ts'
import type {NamedSource, Paths, Pin, Progress} from '../types.ts'

export class DownloadError extends Schema.TaggedError<DownloadError>()('DownloadError', {
  file: Schema.String,
  reason: Schema.Literals([
    'unreachable',
    'timeout',
    'incomplete',
    'redirect',
    'response',
    'oversized',
    'archive',
    'digest',
    'disk',
  ]),
  status: Schema.optionalKey(Schema.Number),
  cause: Schema.optionalKey(Schema.Defect()),
}) {
  override get message() {
    switch (this.reason) {
      case 'unreachable':
        return `Could not download ${this.file}. Check your connection and run setup again: it continues where it stopped.`
      case 'timeout':
        return `Downloading ${this.file} took too long. Run setup again: it continues where it stopped.`
      case 'incomplete':
        return `The download of ${this.file} ended early. Run setup again: it continues where it stopped.`
      case 'redirect':
        return `Unexpected publisher redirect for ${this.file}.`
      case 'response':
        return `Publisher response changed or was unavailable for ${this.file} (HTTP ${this.status}).`
      case 'oversized':
        return `Publisher response exceeded the expected size of ${this.file}.`
      case 'archive':
        return `Unexpected publisher archive for ${this.file}. Check for a package update.`
      case 'digest':
        return `Source verification failed for ${this.file}. No new package was mounted.`
      case 'disk':
        return `Cannot store ${this.file}. Check permissions and free disk space.`
    }
  }
}

/** A publisher file, or a part of one, whose address and size are fixed in the code. */
export interface Source {
  /** What to call it in messages. */
  readonly file: string
  readonly url: string
  /** How many bytes to transfer. */
  readonly bytes: number
  /** The part of a larger file to transfer: where it starts, and the size of the whole. */
  readonly range?: {readonly start: number; readonly of: number} | undefined
  /** The domain whose hosts may answer in place of the one in `url`. Without it, a redirect is refused. */
  readonly redirects?: string | undefined
  readonly minutes: number
}

export interface Receiving<A, E> {
  /** Where the bytes gather. What is there already is continued; the next run finds what this one leaves. */
  readonly partial: string
  /** Checks and stores the complete bytes. Whatever it answers, the partial file goes. */
  readonly accept: (bytes: Buffer) => Effect.Effect<A, E>
  readonly received?: ((bytes: number) => void) | undefined
}

export class Downloads extends Context.Service<
  Downloads,
  {
    readonly receive: <A, E>(source: Source, into: Receiving<A, E>) => Effect.Effect<A, E | DownloadError>
    /**
     * The character's publisher files, in `cache` under their SHA-256. Files that are there and intact are
     * not fetched again, and nothing enters the cache before its digest is checked.
     */
    readonly sources: (
      cache: string,
      items: readonly NamedSource[],
      report: (event: Progress) => void,
    ) => Effect.Effect<Paths, DownloadError>
  }
>()('exh/setup/Downloads') {}

const expand = promisify(gunzip)
const digest = (bytes: Uint8Array, algorithm = 'sha256') => createHash(algorithm).update(bytes).digest('hex')

/** Whether these are exactly the pinned bytes. */
export const matches = (bytes: Uint8Array, pin: Pin) => bytes.length === pin.bytes && digest(bytes) === pin.sha256

/** Runs file work to its end even when the fiber is interrupted, so nobody cleans up under it. */
const disk = <A>(file: string, run: () => Promise<A>) =>
  Effect.uninterruptible(
    Effect.tryPromise({try: run, catch: cause => new DownloadError({file, reason: 'disk', cause})}),
  )

/**
 * What a later run can continue: the transfer stopped, or the server refused to go on for now (429, 503),
 * but no byte of it was wrong. A 416 says that what is there does not fit the file.
 */
const resumable = (error: DownloadError) =>
  error.reason === 'unreachable' ||
  error.reason === 'timeout' ||
  error.reason === 'incomplete' ||
  (error.reason === 'response' && error.status !== undefined && error.status >= 400 && error.status !== 416)

async function openPartial(path: string) {
  const file = await open(path, constants.O_RDWR | constants.O_CREAT | constants.O_NOFOLLOW, 0o600)
  if ((await file.stat()).isFile()) return file
  await file.close()
  throw Error('Not a regular file.')
}

/** Closes the partial file, which goes when nothing arrived. */
async function closePartial(path: string, file: FileHandle) {
  const {size} = await file.stat()
  await file.close()
  if (size === 0) await rm(path)
}

async function readAll(file: FileHandle, bytes: number) {
  const data = Buffer.alloc(bytes)
  let read = 0
  while (read < bytes) {
    const {bytesRead} = await file.read(data, read, bytes - read, read)
    if (!bytesRead) throw Error('The partial file shrank.')
    read += bytesRead
  }
  return data
}

function mayRedirect(source: Source, url: URL) {
  const {redirects} = source
  if (redirects === undefined) return false
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return false
  return url.host === new URL(source.url).host || url.host === redirects || url.host.endsWith('.' + redirects)
}

/** Every pinned file of one Epic archive, checked: the archive by its SHA-1, each member by its SHA-256. */
export const unpackSources = Effect.fn('Downloads.unpackSources')(function* (
  items: readonly NamedSource[],
  compressed: Buffer,
) {
  const [first] = items
  if (!first) return []
  const wrong = (cause?: unknown) => new DownloadError({file: first.name, reason: 'archive', cause})
  const {expanded = 0} = first
  const raw = first.direct
    ? compressed
    : yield* Effect.tryPromise({try: () => expand(compressed, {maxOutputLength: expanded}), catch: wrong})
  if (!first.direct && (raw.length !== expanded || digest(raw, 'sha1') !== first.pack)) return yield* wrong()
  return yield* Effect.forEach(items, item => {
    const {offset = 0} = item
    const bytes = raw.subarray(offset, offset + item.bytes)
    return matches(bytes, item)
      ? Effect.succeed({item, bytes})
      : Effect.fail(new DownloadError({file: item.name, reason: 'digest'}))
  })
})

async function isCached(path: string, pin: Pin) {
  const info = await lstat(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error
  })
  return !!info?.isFile() && info.size === pin.bytes && matches(await readFile(path), pin)
}

/** Writes a private file under another name and moves it into place, so no reader sees half of it. */
async function writePrivate(path: string, bytes: Uint8Array) {
  const temporary = `${path}.${randomUUID()}.new`
  try {
    const file = await open(temporary, 'wx', 0o600)
    try {
      await file.writeFile(bytes)
    } finally {
      await file.close()
    }
    await rename(temporary, path)
  } finally {
    await rm(temporary, {force: true})
  }
}

const make = Effect.gen(function* () {
  const client = yield* HttpClient.HttpClient

  /**
   * Asks for what is missing after `have` bytes. A server that ignores ranges answers from the start.
   * The request carries no trace headers: publishers have no use for them.
   */
  const request = Effect.fnUntraced(
    function* (source: Source, have: number) {
      const first = (source.range?.start ?? 0) + have
      const last = (source.range?.start ?? 0) + source.bytes - 1
      const inPart = source.range !== undefined || have > 0
      let url = new URL(source.url)
      for (let hop = 0; hop < 7; hop++) {
        const headers = {'accept-encoding': 'identity', ...(inPart ? {range: `bytes=${first}-${last}`} : {})}
        const response = yield* HttpClient.withScope(client)
          .execute(HttpClientRequest.get(url, {headers}))
          .pipe(Effect.mapError(cause => new DownloadError({file: source.file, reason: 'unreachable', cause})))
        const {location} = response.headers
        if (response.status >= 300 && response.status < 400 && location !== undefined) {
          url = new URL(location, url)
          if (!mayRedirect(source, url)) return yield* new DownloadError({file: source.file, reason: 'redirect'})
          continue
        }
        const range = `bytes ${first}-${last}/${source.range?.of ?? source.bytes}`
        const from =
          inPart && response.status === 206 && response.headers['content-range'] === range
            ? have
            : source.range === undefined && response.status === 200
              ? 0
              : undefined
        const length = response.headers['content-length']
        if (from === undefined || (length !== undefined && Number(length) !== source.bytes - from))
          return yield* new DownloadError({file: source.file, reason: 'response', status: response.status})
        return {from, body: response.stream}
      }
      return yield* new DownloadError({file: source.file, reason: 'redirect'})
    },
    Effect.provideService(FetchHttpClient.RequestInit, {redirect: 'manual'}),
    Effect.provideService(HttpClient.TracerPropagationEnabled, false),
  )

  /** Brings the partial file to its full size and reads it. */
  const transfer = Effect.fnUntraced(function* (source: Source, partial: string, received: (bytes: number) => void) {
    const {file: name, bytes} = source
    const file = yield* Effect.acquireRelease(
      disk(name, () => openPartial(partial)),
      opened => Effect.promise(() => closePartial(partial, opened).catch(() => {})),
    )
    let size = (yield* disk(name, () => file.stat())).size
    if (size > bytes) {
      yield* disk(name, () => file.truncate(0))
      size = 0
    }
    if (size < bytes) {
      const {from, body} = yield* request(source, size)
      if (from < size) yield* disk(name, () => file.truncate(from))
      size = from
      yield* body.pipe(
        Stream.mapError(cause => new DownloadError({file: name, reason: 'unreachable', cause})),
        Stream.runForEach(chunk => {
          if (size + chunk.length > bytes) return Effect.fail(new DownloadError({file: name, reason: 'oversized'}))
          return disk(name, async () => {
            for (let done = 0; done < chunk.length;)
              done += (await file.write(chunk, done, chunk.length - done, size + done)).bytesWritten
            size += chunk.length
          }).pipe(Effect.andThen(Effect.sync(() => received(size))))
        }),
      )
      if (size < bytes) return yield* new DownloadError({file: name, reason: 'incomplete'})
    }
    return yield* disk(name, () => readAll(file, bytes))
  }, Effect.scoped)

  const receive = Effect.fn('Downloads.receive')(function* <A, E>(source: Source, into: Receiving<A, E>) {
    const drop = Effect.promise(() => rm(into.partial, {force: true}).catch(() => {}))
    const bytes = yield* transfer(source, into.partial, into.received ?? (() => {})).pipe(
      Effect.timeoutOrElse({
        duration: `${source.minutes} minutes`,
        orElse: () => Effect.fail(new DownloadError({file: source.file, reason: 'timeout'})),
      }),
      Effect.tapError(error => (resumable(error) ? Effect.void : drop)),
    )
    return yield* into.accept(bytes).pipe(Effect.onExit(exit => (Exit.hasInterrupts(exit) ? Effect.void : drop)))
  })

  const sources = Effect.fn('Downloads.sources')(function* (
    cache: string,
    items: readonly NamedSource[],
    report: (event: Progress) => void,
  ) {
    let done = 0
    for (const [pack, members] of Map.groupBy(items, item => item.pack)) {
      const missing: NamedSource[] = []
      for (const item of members)
        if (!(yield* disk(item.name, () => isCached(join(cache, item.sha256), item)))) missing.push(item)
      const [first] = members
      const [wanted] = missing
      if (!first) continue
      if (wanted) {
        report({bytes: done, message: 'Downloading ' + wanted.name})
        let next = 0
        yield* receive(
          {file: first.name, url: characterSourceUrl(first), bytes: first.compressed, minutes: 10},
          {
            partial: join(cache, pack + '.part'),
            received: bytes => {
              if (bytes < next) return
              report({bytes: done + bytes})
              next = bytes + 262144
            },
            accept: Effect.fnUntraced(function* (archive: Buffer) {
              for (const {item, bytes} of yield* unpackSources(missing, archive))
                yield* disk(item.name, () => writePrivate(join(cache, item.sha256), bytes))
            }),
          },
        )
      }
      done += first.compressed
      report({bytes: done, message: (wanted ? 'Verified ' : 'Reused ') + first.name})
    }
    return Object.fromEntries(items.map(item => [item.name, join(cache, item.sha256)]))
  })

  return Downloads.of({receive, sources})
})

export const layer = Layer.effect(Downloads, make)
