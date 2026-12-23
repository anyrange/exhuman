// What `exh_status` answers: whether the character files are there, the daemon and its sessions, and the
// next step. It starts nothing, so it is safe to call first.
import {readdir} from 'node:fs/promises'
import type {DaemonStatus} from '@exhuman/contracts'
import {connect, runRemote} from './client.ts'
import {callText} from './call.ts'
import {commandNamed} from './manifest.ts'
import {paths} from './paths.ts'
import {checkSetup} from './setup.ts'

/** Checking every installed file takes seconds: once they are found good, not again. */
let good = false

/** Whether the character files are there. A character that is open has them. */
async function installed(open: boolean): Promise<{ready: boolean; missing: string[]}> {
  if (open || good) return {ready: true, missing: []}
  const {ready, groups} = await checkSetup()
  good = ready
  return {ready, missing: groups.filter(group => !group.ready).map(({title}) => title)}
}

export async function status(session: string | undefined) {
  const daemon = await connect({start: false})
  const live = daemon ? (((await runRemote('daemon.status', {gpu: false})) as DaemonStatus).sessions ?? []) : []
  const open = new Set(live.map(({name}) => name))
  const saved = (await readdir(paths().sessions).catch((): string[] => [])).filter(
    name => !name.startsWith('.') && !open.has(name),
  )
  const sessions = [
    ...live.map(({name, status, revision}) => ({name, status, revision})),
    ...saved.map(name => ({name, status: 'saved'})),
  ]
  const known = session !== undefined && sessions.some(({name}) => name === session)
  const {ready, missing} = await installed(live.some(({status}) => status === 'ready'))
  return {
    setup: ready ? 'installed' : 'missing',
    ...(missing.length ? {missing} : {}),
    daemon: daemon ? 'running' : 'not running, starts with the first command',
    session: session ?? null,
    sessions,
    next: !ready
      ? 'Ask the person to run `exh setup` in a terminal. Only they can accept its terms.'
      : known
        ? 'Resumes with the next call for it.'
        : callText('mcp', commandNamed('session.open')!, {name: session ?? 'hero', preset: 'neutral'}),
  }
}
