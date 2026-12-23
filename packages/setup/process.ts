import {execFile, type ExecFileException} from 'node:child_process'
import * as Effect from 'effect/Effect'

export interface ProcessOptions {
  readonly cwd?: string | undefined
  /** The whole environment of the child. It inherits nothing. */
  readonly env: NodeJS.ProcessEnv
  readonly timeout: number
  /** The most it may print, in bytes. */
  readonly maxOutput?: number | undefined
  /** Sent to its standard input. */
  readonly input?: string | undefined
}

/** How a program ended that did not succeed. Its output is private: it may hold paths and data. */
export interface ProcessFailure {
  readonly reason: 'timeout' | 'exit' | 'output' | 'start'
  readonly code: number | undefined
  readonly stderr: string
  readonly cause: unknown
}

function failure(cause: ExecFileException, stderr: Buffer): ProcessFailure {
  const code = typeof cause.code === 'number' ? cause.code : undefined
  // Node types `code` as a number, but its own errors carry a name there.
  const tooLong = (cause.code as unknown) === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER'
  const reason = tooLong ? 'output' : cause.killed ? 'timeout' : code !== undefined ? 'exit' : 'start'
  return {reason, code, stderr: stderr.toString(), cause}
}

/**
 * Runs a program and answers what it printed. An interruption stops the program and waits until it is
 * gone, so the caller can remove the folder it worked in.
 */
export const runProcess = (program: string, args: readonly string[], options: ProcessOptions) =>
  Effect.callback<Buffer, ProcessFailure>(resume => {
    const child = execFile(
      program,
      [...args],
      {
        cwd: options.cwd,
        env: options.env,
        timeout: options.timeout,
        maxBuffer: options.maxOutput ?? 1024 * 1024,
        windowsHide: true,
        encoding: 'buffer',
      },
      (error, stdout, stderr) => resume(error ? Effect.fail(failure(error, stderr)) : Effect.succeed(stdout)),
    )
    child.stdin?.on('error', () => {}) // It may exit before it reads its input; the callback reports why.
    child.stdin?.end(options.input)
    return Effect.callback<void>(done => {
      const gone = child.pid === undefined || child.exitCode !== null || child.signalCode !== null
      if (gone) return done(Effect.void)
      child.once('close', () => done(Effect.void))
      child.kill()
    })
  })
