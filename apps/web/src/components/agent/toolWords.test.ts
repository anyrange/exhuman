import {describe, expect, it} from '@effect/vitest'
import {picturesIn, scriptCommands, toolDetails, toolLine, type ToolCall} from './toolWords'

const call = (tool: string, input?: unknown, more: Partial<ToolCall> = {}): ToolCall => ({
  title: tool,
  tool: `mcp__nest__${tool}`,
  status: 'completed',
  input,
  ...more,
})
const run = (script: string, more?: Partial<ToolCall>) => toolLine(call('exh_run', {script}, more))

describe('the words for a tool call', () => {
  it('say which parts a script changes', () => {
    expect(run('body.set({waist: 64}); hair.set({style: "lob"})')).toBe('Changed the body and the hair')
    expect(run('eyes.set({}); skin.set({}); lips.set({})')).toBe('Changed the eyes, the skin and the lips')
    expect(run('body.set({});face.set({});hair.set({});clothing.add("x")')).toBe('Changed the character')
    expect(run('character({body: {waist: 64}})')).toBe('Changed the character')
    expect(run('render("face")')).toBe('Looked at the character')
    expect(run('')).toBe('Looked at the character')
  })

  it('follow how the call goes', () => {
    expect(run('hair.set({})', {status: 'running'})).toBe('Changing the hair')
    expect(run('hair.set({})', {status: 'failed'})).toBe('Changing the hair did not work')
  })

  it('name one command, under either of its names', () => {
    const line = (command: string, input?: unknown) => toolLine(call('exh_call', {command, input}))
    expect(line('render', {view: 'face-left'})).toBe('Looked at the face')
    expect(line('render.compare')).toBe('Compared with the picture')
    expect(line('render_sheet')).toBe('Looked from several sides')
    expect(line('face.set')).toBe('Changed the face')
    expect(line('body.measure')).toBe('Measured the body')
    expect(line('catalog.list')).toBe('Looked through what there is')
    expect(line('no.such')).toBe('Worked')
  })

  it('cover steps, the guide and the tools of others', () => {
    expect(toolLine(call('exh_run', {commands: [{command: 'pose.set', input: {}}]}))).toBe('Changed the pose')
    expect(toolLine(call('exh_guide', {topic: 'body,face'}))).toBe('Read up on body, face')
    expect(toolLine(call('submit_result'))).toBe('Wrote down the result')
    expect(toolLine({title: 'Read notes.txt', status: 'running'})).toBe('Read notes.txt')
  })

  it('see functions of a script, and no methods or unknown names', () => {
    expect(scriptCommands('const m = await body.measure(); Math.max(1); log(m); render ("face"); render("x")')).toEqual(
      ['body.measure', 'render'],
    )
  })
})

describe('the answer of a tool call', () => {
  const text = JSON.stringify({path: '/r/a.png', files: [{path: '/r/b.webp'}, {path: '/r/c.glb'}], reference: '/x.png'})
  const picture = {type: 'image', data: '', mimeType: 'image/png'}

  it('names its pictures, whichever way it is wrapped', () => {
    for (const output of [
      text,
      [{type: 'text', text}, picture],
      {content: [{type: 'text', text}]},
      JSON.stringify([{text}]),
    ])
      expect(picturesIn(call('exh_run', {}, {output}))).toEqual(['/r/a.png', '/r/b.webp'])
    expect(picturesIn(call('exh_run', {}, {content: [{type: 'text', text}]}))).toHaveLength(2)
    expect(picturesIn(call('exh_run', {}, {output: text.slice(0, 30)}))).toEqual(['/r/a.png'])
    expect(picturesIn(call('exh_run'))).toEqual([])
  })

  it('shows the script as it was written, and never the bytes of a picture', () => {
    const shown = toolDetails(
      call(
        'exh_run',
        {script: 'a()\nb()'},
        {
          output: [
            {type: 'text', text: 'ok'},
            {type: 'image', source: {data: 'AAAA'}},
          ],
        },
      ),
    )
    expect(shown).toEqual({input: 'a()\nb()', output: 'ok'})
    expect(toolDetails(call('x', 'y'.repeat(9000))).input.length).toBeLessThan(6100)
  })
})
