// The shapes the modules of this package share.

/** A file's exact bytes: how many, and their SHA-256. */
export interface Pin {
  readonly bytes: number
  readonly sha256: string
}

/** One file of the installed character (pack-files.json). `legacy` is an older encoding of the same data. */
export interface PackFile extends Pin {
  readonly group: string
  readonly legacy?: Pin | undefined
}

/** One publisher file (character-pins.json): a slice of a dependency archive, or a file fetched by itself. */
export interface PinnedSource extends Pin {
  readonly path: string
  /** The archive's SHA-1 and its size as sent. Files from one archive share it. */
  readonly pack: string
  readonly compressed: number
  /** Fetched by itself from the pinned source revision, not from an archive. */
  readonly direct?: boolean | undefined
  readonly offset?: number | undefined
  readonly expanded?: number | undefined
  readonly remote?: string | undefined
  readonly blob?: string | undefined
}

export interface NamedSource extends PinnedSource {
  readonly name: string
}

/** Paths by source name or output key. */
export type Paths = Readonly<Record<string, string>>

export interface Progress {
  bytes: number
  message?: string | undefined
}

export interface ConvertJob {
  sources: Paths
  outputs: Paths
  signal?: AbortSignal | undefined
  progress?: ((message: string) => void) | undefined
}

export interface Cancellable {
  signal?: AbortSignal | undefined
}

/** Whether a converter can run here, and if not, what to do about it. */
export interface Availability {
  available: boolean
  reason?: string | undefined
}
