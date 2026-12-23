import {mkdir, open, stat, writeFile} from 'node:fs/promises'
import {basename, dirname, extname, isAbsolute, join, resolve, sep} from 'node:path'
import {FILE_CHUNK_BYTES, FILE_MIME, InvalidInput, NotFound, type FilePart} from '@exhuman/contracts'
import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Stream from 'effect/Stream'
import {paths} from '../paths.ts'

export interface Target {
  readonly kind: 'renders' | 'exports'
  readonly session: string
  /** Where the caller wants it, absolute or relative to `cwd`. */
  readonly out?: string | undefined
  readonly cwd?: string | undefined
  /** The file name in the daemon's own folder when `out` is not given. */
  readonly fallback: string
}

/**
 * The folders that files may be written to, for a caller that is not the person at the computer: an agent
 * inside exhuman has no files of its own, and must not reach theirs through `--out`. Undefined is anywhere.
 */
export const WritesWithin = Context.Reference<ReadonlyArray<string> | undefined>('exh/Files/WritesWithin', {
  defaultValue: () => undefined,
})

/** Files the daemon writes for people, and gives back to clients. */
export class Files extends Context.Service<
  Files,
  {
    readonly targetPath: (target: Target) => string
    /** Write a file, with its folder. Gives true when it replaced one. */
    readonly write: (path: string, bytes: string | Uint8Array) => Effect.Effect<boolean, InvalidInput>
    /** A file this daemon produced: its header, then its bytes. */
    readonly read: (path: string) => Stream.Stream<FilePart, NotFound>
  }
>()('exh/Files') {}

/** `path` as the caller meant it: relative to the folder they called from. */
export const absolute = (path: string, cwd: string | undefined) =>
  isAbsolute(path) ? path : resolve(cwd || process.cwd(), path)

const mimeOf = (path: string) =>
  Object.entries(FILE_MIME).find(([extension]) => extension === extname(path))?.[1] ?? 'application/octet-stream'

const make = Effect.sync(() => {
  const produced = new Set<string>()

  const targetPath = ({kind, session, out, cwd, fallback}: Target) =>
    out ? absolute(out, cwd) : join(paths()[kind], session, fallback)

  const write = Effect.fn('Files.write')(function* (path: string, bytes: string | Uint8Array) {
    const folders = yield* WritesWithin
    if (folders !== undefined && !folders.some(folder => resolve(path).startsWith(folder + sep)))
      return yield* new InvalidInput({
        reason: `Agents inside exhuman do not write to ${path}.`,
        hint: 'Leave the path out, or give a file name alone.',
      })
    return yield* Effect.tryPromise({
      try: async () => {
        const replaced = await stat(path).then(
          () => true,
          () => false,
        )
        await mkdir(dirname(path), {recursive: true})
        await writeFile(path, bytes)
        produced.add(path)
        return replaced
      },
      catch: cause =>
        new InvalidInput({
          reason: `Cannot write ${path} (${(cause as NodeJS.ErrnoException).code ?? 'unknown error'}).`,
          hint: 'Choose a path this user can write to with --out, or free some disk space.',
        }),
    })
  })

  /** Only files this daemon wrote, in its renders or exports folder, or the pictures given to its agents. */
  const find = (path: string) =>
    Effect.gen(function* () {
      const target = resolve(path)
      const {renders, exports, agents} = paths()
      if (
        !produced.has(target) &&
        ![renders, exports, join(agents, 'pictures')].some(root => target.startsWith(root + sep))
      )
        return yield* new NotFound({resource: 'foreignFile', id: target})
      const info = yield* Effect.promise(() => stat(target).catch(() => null))
      if (!info?.isFile()) return yield* new NotFound({resource: 'file', id: target})
      return {path: target, size: info.size}
    })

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
      find(path).pipe(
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

  return Files.of({targetPath, write, read})
})

export const layer = Layer.effect(Files, make)
