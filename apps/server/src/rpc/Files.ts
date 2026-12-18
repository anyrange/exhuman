import {open} from 'node:fs/promises'
import {basename, extname} from 'node:path'
import {FILE_CHUNK_BYTES, FILE_MIME, NotFound, type FilePart} from '@exhuman/contracts'
import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Stream from 'effect/Stream'
import * as DaemonHost from './DaemonHost.ts'
import {attempting} from './errors.ts'

export class Files extends Context.Service<
  Files,
  {
    /** A file this daemon produced: its header, then its bytes. */
    readonly read: (path: string) => Stream.Stream<FilePart, NotFound>
  }
>()('exh/rpc/Files') {}

const mimeOf = (path: string) =>
  Object.entries(FILE_MIME).find(([extension]) => extension === extname(path))?.[1] ?? 'application/octet-stream'

const make = Effect.gen(function* () {
  const manager = yield* DaemonHost.DaemonHost

  const chunks = (path: string, size: number) =>
    Stream.unwrap(
      Effect.gen(function* () {
        const file = yield* Effect.acquireRelease(
          Effect.tryPromise({try: () => open(path), catch: () => new NotFound({resource: 'file', id: path})}),
          handle => Effect.promise(() => handle.close()),
        )
        return Stream.unfold(0, (offset: number) =>
          offset >= size
            ? Effect.succeed(undefined)
            : Effect.tryPromise({
                try: () => file.read(new Uint8Array(Math.min(FILE_CHUNK_BYTES, size - offset)), 0, null, offset),
                catch: () => new NotFound({resource: 'file', id: path}),
              }).pipe(
                Effect.map(({buffer, bytesRead}) =>
                  bytesRead === 0
                    ? undefined
                    : ([
                        {type: 'chunk', offset, bytes: buffer.subarray(0, bytesRead)} satisfies FilePart,
                        offset + bytesRead,
                      ] as const),
                ),
              ),
        )
      }),
    )

  const read = (path: string) =>
    Stream.unwrap(
      attempting(manager, {command: 'Files.Read'}, () => manager.producedFile(path)).pipe(
        Effect.catch(error => (error._tag === 'NotFound' ? Effect.fail(error) : Effect.die(error))),
        Effect.map(file => {
          const header: FilePart = {
            type: 'header',
            name: basename(file.path).replace(/[^\w.-]+/g, '_'),
            mimeType: mimeOf(file.path),
            size: file.size,
          }
          return Stream.concat(Stream.make(header), chunks(file.path, file.size))
        }),
      ),
    )

  return Files.of({read})
})

export const layer = Layer.effect(Files, make)
