import {randomUUID} from 'node:crypto'
import {lstat, mkdir, mkdtemp, open, realpath, rename, rm} from 'node:fs/promises'
import {dirname, join} from 'node:path'
import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Schema from 'effect/Schema'
import type {AssetRoots} from '../asset-roots.ts'
import {managedFolder} from '../character-catalog.ts'
import {packFile} from '../pack-files.ts'
import {managed} from '../package-catalog.ts'
import {inspectPackages, readMountedFile, readMountedPackage, readPackFile, validate} from '../package-store.ts'

export class StoreError extends Schema.TaggedError<StoreError>()('StoreError', {
  /** A pack file, a package or a folder of the store. */
  file: Schema.String,
  reason: Schema.Literals(['missing', 'link', 'output', 'disk']),
  cause: Schema.optionalKey(Schema.Defect()),
}) {
  override get message() {
    switch (this.reason) {
      case 'missing':
        return `${this.file} is not installed or was changed. Run \`exh setup\` again.`
      case 'link':
        return `Unexpected link in the local package directory (${this.file}).`
      case 'output':
        return `Incompatible output for ${this.file}. Your existing files were preserved.`
      case 'disk':
        return `Cannot write ${this.file} to the package store. Check permissions and free disk space.`
    }
  }
}

/** The installed character files: reading them checked, and putting a verified package in place at once. */
export class PackageStore extends Context.Service<
  PackageStore,
  {
    /** The folder of the installed packages. It may not exist yet. */
    readonly packages: string
    /** What is installed. It reads every file. */
    readonly installed: Effect.Effect<{readonly present: readonly string[]; readonly installed: readonly string[]}>
    /** A character file by its key, from the prepared pack or the store. */
    readonly read: (key: string) => Effect.Effect<Buffer, StoreError>
    /** Whether an optional package is there, by its id. */
    readonly has: (id: string) => Effect.Effect<boolean>
    /** A private folder of the store, made when missing. It never follows a link. */
    readonly folder: (...names: readonly string[]) => Effect.Effect<string, StoreError>
    /** Puts all files of a character group in place, or none of them. */
    readonly publishGroup: (id: string, files: ReadonlyMap<string, Uint8Array>) => Effect.Effect<void, StoreError>
    /** Puts the one file of an optional package in place. */
    readonly publishPackage: (id: string, bytes: Uint8Array) => Effect.Effect<void, StoreError>
  }
>()('exh/setup/PackageStore') {}

/** Runs file work to its end even when the fiber is interrupted: a package is replaced or it is not. */
const disk = <A>(file: string, run: () => Promise<A>) =>
  Effect.uninterruptible(
    Effect.tryPromise({
      try: run,
      catch: cause => (cause instanceof StoreError ? cause : new StoreError({file, reason: 'disk', cause})),
    }),
  )

async function privateFolder(parent: string, name: string) {
  const path = join(await realpath(parent), name)
  await mkdir(path, {recursive: true, mode: 0o700})
  if ((await realpath(path)) !== path) throw new StoreError({file: name, reason: 'link'})
  return path
}

/** Creates a new private file. It fails when the file exists. */
async function writeNew(path: string, bytes: Uint8Array) {
  const file = await open(path, 'wx', 0o600)
  try {
    await file.writeFile(bytes)
  } finally {
    await file.close()
  }
}

/** Calls `fill` with a private folder beside the packages, which is gone afterwards. */
async function staged(base: string, fill: (folder: string) => Promise<void>) {
  const folder = await mkdtemp(join(base, '.prepare-'))
  try {
    await fill(folder)
  } finally {
    await rm(folder, {recursive: true, force: true})
  }
}

/** Swaps a prepared folder in. The folder it replaces is kept beside it and comes back if the swap fails. */
async function replaceFolder(prepared: string, target: string, id: string) {
  const current = await lstat(target).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error
  })
  if (!current) return rename(prepared, target)
  if (!current.isDirectory() || (await realpath(target)) !== target) throw new StoreError({file: id, reason: 'link'})
  const previous = `${target}.previous-${randomUUID()}`
  await rename(target, previous)
  try {
    await rename(prepared, target)
  } catch (error) {
    await rename(previous, target)
    throw error
  }
}

const make = (roots: AssetRoots) => {
  const folder = Effect.fn('PackageStore.folder')((...names: readonly string[]) =>
    disk(names.at(-1) ?? 'packages', async () => {
      await mkdir(roots.packages, {recursive: true, mode: 0o700})
      let path = await realpath(roots.packages)
      for (const name of names) path = await privateFolder(path, name)
      return path
    }),
  )

  const read = Effect.fn('PackageStore.read')((key: string) =>
    Effect.tryPromise({
      try: () => readMountedFile(key, roots),
      catch: cause => new StoreError({file: key, reason: 'missing', cause}),
    }),
  )

  const has = Effect.fn('PackageStore.has')((id: string) =>
    Effect.promise(() =>
      readMountedPackage(id, roots).then(
        () => true,
        () => false,
      ),
    ),
  )

  const publishGroup = Effect.fn('PackageStore.publishGroup')(function* (
    id: string,
    files: ReadonlyMap<string, Uint8Array>,
  ) {
    const base = yield* folder(managedFolder)
    yield* disk(id, () =>
      staged(base, async temporary => {
        for (const [key, bytes] of files) {
          const path = join(temporary, key)
          await mkdir(dirname(path), {recursive: true, mode: 0o700})
          await writeNew(path, bytes)
          // What reached the disk counts, not what was sent there.
          await readPackFile(key, temporary).catch((cause: unknown) => {
            throw new StoreError({file: key, reason: 'output', cause})
          })
        }
        await replaceFolder(temporary, join(base, id), id)
      }),
    )
  })

  const publishPackage = Effect.fn('PackageStore.publishPackage')(function* (id: string, bytes: Uint8Array) {
    const item = managed[id]
    if (!item?.key) return yield* new StoreError({file: id, reason: 'output'})
    const {key, path} = item
    const base = yield* folder()
    yield* disk(id, () =>
      staged(base, async temporary => {
        try {
          validate(bytes, packFile(key))
        } catch (cause) {
          throw new StoreError({file: key, reason: 'output', cause})
        }
        await writeNew(join(temporary, path), bytes)
        await rename(join(temporary, path), join(base, path))
      }),
    )
  })

  return PackageStore.of({
    packages: roots.packages,
    installed: Effect.promise(signal => inspectPackages(roots, signal)).pipe(Effect.withSpan('PackageStore.installed')),
    read,
    has,
    folder,
    publishGroup,
    publishPackage,
  })
}

export const layer = (roots: AssetRoots) => Layer.succeed(PackageStore, make(roots))
