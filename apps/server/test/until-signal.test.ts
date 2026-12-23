import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {describe, expect, it} from 'vite-plus/test'

const module = new URL('../src/until-signal.ts', import.meta.url).href

/** Runs `work` in a process of its own, and answers what it printed and how it ended. */
function start(work: string) {
  const code = `import {untilSignal} from ${JSON.stringify(module)}
    await untilSignal(${work})
    console.log('done')`
  const child = spawn(process.execPath, ['--input-type=module', '--eval', code], {stdio: ['ignore', 'pipe', 'inherit']})
  let output = ''
  child.stdout.on('data', (chunk: Buffer) => (output += chunk.toString()))
  const ended = once(child, 'close').then(([status, signal]: unknown[]) => ({status, signal, output}))
  return {child, ended, started: once(child.stdout, 'data')}
}

describe.skipIf(process.platform === 'win32')('untilSignal', () => {
  it('changes nothing for work that ends by itself', async () => {
    expect(await start(`async () => {}`).ended).toEqual({status: 0, signal: null, output: 'done\n'})
  })

  it.each(['SIGINT', 'SIGTERM'] as const)('lets the work clean up and then ends by %s', async signal => {
    const {child, ended, started} = start(`stop => new Promise((_, reject) => {
      const timer = setInterval(() => {}, 1000)
      stop.addEventListener('abort', () => setTimeout(() => {
        console.log('cleaned')
        clearInterval(timer)
        reject(Error('stopped'))
      }, 50))
      console.log('working')
    })`)
    await started
    child.kill(signal)
    expect(await ended).toEqual({status: null, signal, output: 'working\ncleaned\n'})
  })

  it('a second Ctrl-C ends work that does not stop', async () => {
    const {child, ended, started} = start(`stop => new Promise(() => {
      setInterval(() => {}, 1000)
      stop.addEventListener('abort', () => console.log('stopping'))
      console.log('working')
    })`)
    await started
    const stopping = once(child.stdout, 'data')
    child.kill('SIGINT')
    await stopping
    child.kill('SIGINT')
    expect(await ended).toMatchObject({signal: 'SIGINT'})
  })
})
