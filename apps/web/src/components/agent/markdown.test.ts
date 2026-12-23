import {describe, expect, it} from '@effect/vitest'
import {parseInline, parseMarkdown} from './markdown'

const text = (value: string) => ({kind: 'text', text: value})

describe('inline Markdown', () => {
  it('reads bold, italics, code and links', () => {
    expect(parseInline('a **b `c`** *d* _e_ [f](https://g.dev)')).toEqual([
      text('a '),
      {kind: 'strong', children: [text('b '), {kind: 'code', text: 'c'}]},
      text(' '),
      {kind: 'em', children: [text('d')]},
      text(' '),
      {kind: 'em', children: [text('e')]},
      text(' '),
      {kind: 'link', href: 'https://g.dev', children: [text('f')]},
    ])
  })

  it('leaves names and sums as they are', () => {
    for (const plain of ['face_age and nose_tip', '2 * 3 * 4', '**not closed', '<b>x</b>'])
      expect(parseInline(plain)).toEqual([text(plain)])
  })

  it('links web addresses only, without the full stop after one', () => {
    expect(parseInline('[x](javascript:alert)')).toEqual([text('x')])
    expect(parseInline('see https://a.dev/b.')).toEqual([
      text('see '),
      {kind: 'link', href: 'https://a.dev/b', children: [text('https://a.dev/b')]},
      text('.'),
    ])
  })
})

describe('blocks of Markdown', () => {
  it('reads paragraphs, headings, lists and code', () => {
    const blocks = parseMarkdown('# Title\nOne\ntwo\n\n- a\n- b\n  - c\n\n1. x\n2. y\n\n```js\n- no list\n```\nend')
    expect(blocks.map(({kind}) => kind)).toEqual(['heading', 'paragraph', 'list', 'list', 'code', 'paragraph'])
    expect(blocks[1]).toEqual({kind: 'paragraph', content: [text('One\ntwo')]})
    expect(blocks[2]).toMatchObject({ordered: false, items: [{nested: []}, {nested: [{kind: 'list'}]}]})
    expect(blocks[3]).toMatchObject({ordered: true, start: 1, items: [{}, {}]})
    expect(blocks[4]).toEqual({kind: 'code', text: '- no list'})
  })

  it('ends on any piece of a text that is still being written', () => {
    const whole = '# T\n\n- a\n\n  b\n - c\n> q\n---\n```\nx\n\n1) z\n* **b'
    for (let end = 0; end <= whole.length; end += 1) expect(() => parseMarkdown(whole.slice(0, end))).not.toThrow()
    expect(parseMarkdown('```\nx = 1')).toEqual([{kind: 'code', text: 'x = 1'}])
  })
})
