// The Markdown that agents write in short answers: paragraphs, headings, lists, code, bold, italics and
// links. It becomes data that Markdown.tsx renders as text, so nothing an agent says is ever HTML.

export type Inline =
  | {readonly kind: 'text' | 'code'; readonly text: string}
  | {readonly kind: 'strong' | 'em'; readonly children: ReadonlyArray<Inline>}
  | {readonly kind: 'link'; readonly href: string; readonly children: ReadonlyArray<Inline>}

export interface ListItem {
  readonly content: ReadonlyArray<Inline>
  readonly nested: ReadonlyArray<Block>
}

export type Block =
  | {readonly kind: 'paragraph' | 'heading' | 'quote'; readonly content: ReadonlyArray<Inline>}
  | {readonly kind: 'code'; readonly text: string}
  | {readonly kind: 'list'; readonly ordered: boolean; readonly start: number; readonly items: ReadonlyArray<ListItem>}
  | {readonly kind: 'rule'}

const INLINE =
  /(`+)([\s\S]+?)\1(?!`)|\*\*(?=\S)([\s\S]+?\S|\S)\*\*|(?<![\w*])\*(?=[^\s*])([^*]*[^\s*])\*(?![\w*])|(?<!\w)_(?=[^\s_])([^_]*[^\s_])_(?!\w)|\[([^\]]+)\]\(([^)\s]+)\)|(https?:\/\/[^\s<>)\]]*[^\s<>)\].,;:!?])/g

const SAFE_LINK = /^(https?:|mailto:)/i

export const parseInline = (text: string): ReadonlyArray<Inline> => {
  const parts: Array<Inline> = []
  const plain = (from: number, to: number) => {
    if (to > from) parts.push({kind: 'text', text: text.slice(from, to)})
  }
  let end = 0
  for (const match of text.matchAll(INLINE)) {
    const [whole, , code, strong, star, line, label, href, url] = match
    plain(end, match.index)
    end = match.index + whole.length
    const em = star ?? line
    if (code !== undefined) parts.push({kind: 'code', text: code})
    else if (strong !== undefined) parts.push({kind: 'strong', children: parseInline(strong)})
    else if (em !== undefined) parts.push({kind: 'em', children: parseInline(em)})
    else if (url !== undefined) parts.push({kind: 'link', href: url, children: [{kind: 'text', text: url}]})
    else if (label !== undefined && href !== undefined)
      // A link to a file or to a script is only its words.
      parts.push(
        ...(SAFE_LINK.test(href) ? [{kind: 'link' as const, href, children: parseInline(label)}] : parseInline(label)),
      )
  }
  plain(end, text.length)
  return parts
}

const FENCE = /^\s*(```+|~~~+)/
const HEADING = /^\s{0,3}#{1,6}\s+(.*?)\s*#*$/
const ITEM = /^(\s*)(?:[-*+]|(\d{1,9})[.)])\s+(.*)$/
const RULE = /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/
const QUOTE = /^\s{0,3}>\s?/

const startsBlock = (line: string) =>
  line.trim() === '' || [FENCE, HEADING, ITEM, RULE, QUOTE].some(pattern => pattern.test(line))

const indentOf = (line: string) => line.length - line.trimStart().length

export const parseMarkdown = (source: string): ReadonlyArray<Block> => blocksOf(source.replaceAll('\r', '').split('\n'))

const blocksOf = (lines: ReadonlyArray<string>): ReadonlyArray<Block> => {
  const blocks: Array<Block> = []
  let at = 0
  const line = () => lines[at] ?? ''
  /** Takes lines while `keep` says so. */
  const take = (keep: (text: string) => boolean) => {
    const from = at
    while (at < lines.length && keep(line())) at += 1
    return lines.slice(from, at)
  }
  while (at < lines.length) {
    const fence = FENCE.exec(line())?.[1]
    const heading = HEADING.exec(line())
    if (line().trim() === '') at += 1
    else if (fence !== undefined) {
      at += 1
      // Without its end it is still being written, and goes on to the last line.
      const code = take(text => !text.trim().startsWith(fence))
      at += 1
      blocks.push({kind: 'code', text: code.join('\n')})
    } else if (heading !== null) {
      at += 1
      blocks.push({kind: 'heading', content: parseInline(heading[1] ?? '')})
    } else if (RULE.test(line())) {
      at += 1
      blocks.push({kind: 'rule'})
    } else if (QUOTE.test(line())) {
      const quote = take(text => QUOTE.test(text)).map(text => text.replace(QUOTE, ''))
      blocks.push({kind: 'quote', content: parseInline(quote.join('\n'))})
    } else if (ITEM.test(line())) blocks.push(listAt())
    else {
      const first = line()
      at += 1
      blocks.push({
        kind: 'paragraph',
        content: parseInline([first, ...take(text => !startsBlock(text))].join('\n').trim()),
      })
    }
  }

  function listAt(): Block {
    const [, lead = '', number] = ITEM.exec(line()) ?? []
    const indent = lead.length
    const ordered = number !== undefined
    const items: Array<ListItem> = []
    for (;;) {
      const item = ITEM.exec(line())
      if (at >= lines.length || item === null || (item[1] ?? '').length !== indent) break
      if ((item[2] !== undefined) !== ordered) break
      at += 1
      const words = take(text => !startsBlock(text))
      const nested = take(text => text.trim() !== '' && indentOf(text) > indent)
      items.push({
        content: parseInline([item[3] ?? '', ...words.map(text => text.trim())].join('\n')),
        nested: blocksOf(nested),
      })
      // One empty line between two items does not end the list.
      const next = ITEM.exec(lines[at + 1] ?? '')
      if (line().trim() === '' && next !== null && (next[1] ?? '').length === indent) at += 1
    }
    return {kind: 'list', ordered, start: Number(number ?? 1), items}
  }

  return blocks
}
