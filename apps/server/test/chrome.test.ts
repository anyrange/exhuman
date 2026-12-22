import type {Browser} from 'playwright-core'
import {describe, expect, it} from 'vite-plus/test'
import {launchAnswering} from '../src/daemon/chrome.ts'

const browser = (newPage: () => Promise<unknown>) => {
  const fake = {closed: false, newPage, close: async () => void (fake.closed = true)}
  return fake
}
const working = () => browser(async () => ({close: async () => {}}))
const stuck = () => browser(() => new Promise(() => {}))

describe('launchAnswering', () => {
  const launching = (made: ReadonlyArray<ReturnType<typeof browser>>, lines: string[] = []) => {
    const queue = [...made]
    return launchAnswering(
      async () => queue.shift() as unknown as Browser,
      line => lines.push(line),
      10,
    )
  }

  it('gives a browser that opens a page', async () => {
    const good = working()
    expect(await launching([good])).toBe(good)
    expect(good.closed).toBe(false)
  })

  it('replaces one that starts but never opens a page', async () => {
    const [bad, good, lines] = [stuck(), working(), [] as string[]]
    expect(await launching([bad, good], lines)).toBe(good)
    expect(bad.closed).toBe(true)
    expect(lines).toEqual(['chrome started but opened no page in 10 ms; starting another'])
  })

  it('gives up after a few', async () => {
    await expect(launching([stuck(), stuck(), stuck()])).rejects.toThrow('did not open a page')
  })
})
