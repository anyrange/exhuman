// Scripts: what they can call and reach, the order of their commands, and where errors point.
import {allCommands} from '@exhuman/contracts'
import * as Effect from 'effect/Effect'
import {describe, expect, it, vi} from 'vite-plus/test'
import {scriptFunctions, scriptInput} from '../src/script/api.ts'
import {runScript, type Limits} from '../src/script/sandbox.ts'

// Every script has a thread of its own, which a busy machine is slow to start.
vi.setConfig({testTimeout: 60_000})

type Call = readonly [command: string, input: unknown]

/** Run `source` against commands that answer with their own input. */
const run = async (
  source: string,
  {
    args,
    limits,
    answer = (_command, input) => input,
  }: {args?: unknown; limits?: Partial<Limits>; answer?: (...call: Call) => unknown} = {},
) => {
  const calls: Array<Call> = []
  const call = (command: string, input: unknown) =>
    Effect.sync(() => {
      calls.push([command, input])
      return answer(command, input)
    })
  const outcome = await Effect.runPromise(
    runScript({source, file: 'hero.js', args, limits, call}).pipe(
      Effect.match({
        onSuccess: log => ({log, error: '', hint: ''}),
        onFailure: error => ({log: [], error: error.message, hint: 'hint' in error ? (error.hint ?? '') : ''}),
      }),
    ),
  )
  return {...outcome, calls}
}

describe('the functions of a script', () => {
  it('are the batchable commands, all of them', () => {
    expect(scriptFunctions.map(({command}) => command)).toEqual(
      allCommands.filter(({batchable}) => batchable).map(({name}) => name),
    )
  })

  it('take positional values first and the rest by name', () => {
    const input = (name: string, ...args: Array<unknown>) =>
      scriptInput(
        allCommands.find(command => command.name === name)!,
        args,
      )
    expect(input('hair.set', 'lob', {color: '#3b2417'})).toEqual({style: 'lob', color: '#3b2417'})
    expect(input('body.set', {values: {waist: 64}})).toEqual({values: {waist: 64}})
    expect(() => input('hair.set', 'lob', {colour: '#3b2417'})).toThrow(/did you mean "color"/)
    expect(() => input('undo', 1, 2, 3)).toThrow(/Unexpected argument 2/)
  })
})

describe('a script', () => {
  it('runs its commands in order, also without await', async () => {
    const {calls, log} = await run(
      `
      hair.set('lob')
      const {waist} = await body.set({values: {waist: args.waist}}).then(answer => answer.values)
      lips.set({values: {lipTint: 30}})
      log('waist', waist, {a: [1]})
    `,
      {args: {waist: 64}},
    )
    expect(calls.map(([command]) => command)).toEqual(['hair.set', 'body.set', 'lips.set'])
    expect(calls[1]).toEqual(['body.set', {values: {waist: 64}}])
    expect(log).toEqual(['waist 64 {"a":[1]}'])
  })

  it('reaches nothing outside', async () => {
    const {log} = await run(
      `log(['process', 'require', 'fetch', 'setTimeout', 'Buffer', 'WebAssembly'].filter(name => name in globalThis).length)`,
    )
    expect(log[0]).toBe('0')
    expect((await run(`(() => {}).constructor('return process')()`)).error).toMatch(/process is not defined/)
    expect((await run(`import fs from 'fs'`)).hint).toMatch(/without imports/)
    expect((await run('setTimeout(() => {}, 1)')).hint).toMatch(/no timers/)
  })

  it('is stopped when it does not end', async () => {
    const limits = {timeMs: 300}
    const [loop, awaits, recursion] = await Promise.all([
      run('while (true) {}', {limits}),
      run('for (;;) await 0', {limits}),
      run('const f = () => f() + 1; f()'),
    ])
    expect(loop.error).toMatch(/ran for 0.3 s without coming to an end/)
    expect(awaits.error).toMatch(/ran for 0.3 s without coming to an end/)
    expect(recursion.error).toMatch(/^hero\.js:1:\d+ RangeError/)
  })

  it('is stopped when it takes too much memory', async () => {
    const {error} = await run('const all = []; for (;;) all.push("x".repeat(1e5) + all.length)', {
      limits: {memoryBytes: 8 << 20},
    })
    expect(error).toMatch(/used more than 8 MB/)
  })

  it('is told where a mistake is, which command, and the closest name', async () => {
    expect(await run('\n  hiar.set("lob")')).toMatchObject({
      error: 'hero.js:2:3 ReferenceError: hiar is not defined',
      hint: 'Did you mean hair?',
    })
    expect((await run('hair.st("lob")')).hint).toMatch(/hair\.set/)
    expect((await run('log(1)\nhair.set("lob", {colour: 1})')).error).toMatch(
      /^hero\.js:2:\d+ hair\.set: .*"colour".*"color"/,
    )
    expect((await run('const x = ;')).error).toMatch(/^hero\.js:1:\d+ SyntaxError/)
  })

  it('does not lose an error in something nobody awaited', async () => {
    const {error} = await run('async function late() {\n  await 0\n  missing()\n}\nlate()\nhair.set("lob")')
    expect(error).toMatch(/^hero\.js:3:\d+ ReferenceError: missing is not defined/)
  })

  it('never gets a picture as text', async () => {
    const {log} = await run('log(Object.keys(await render("face")))', {
      answer: () => ({path: 'a.png', imageBase64: 'AAAA'}),
    })
    expect(log).toEqual(['["path"]'])
  })
})

describe('mistakes that need no second run', () => {
  it('lets a script end with return, and errors keep their line', async () => {
    const {log, error, calls} = await run("body.set({waist: 66})\nreturn 'done'")
    expect({log, error}).toEqual({log: ['done'], error: ''})
    expect(calls).toHaveLength(1)
    expect((await run('\nbody.nothing()\nreturn 1')).error).toMatch(/2:/)
  })

  it('names the missing await', async () => {
    const {error} = await run('const worn = clothing.list().items')
    expect(error).toContain('write (await clothing.list(...)).items')
    expect((await run('log((await clothing.list({regions: true})).regions)')).log).toEqual(['true'])
    expect((await run('await Promise.all([body.set({waist: 66}), hair.set({style: "lob"})])')).error).toBe('')
  })
})
