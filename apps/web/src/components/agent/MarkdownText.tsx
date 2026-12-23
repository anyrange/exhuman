import {Fragment, memo, type ReactNode} from 'react'
import {parseMarkdown, type Block, type Inline} from './markdown'

/* oxlint-disable react/no-array-index-key -- parsed text has no ids, and one that streams only grows at its
   end, so a place in it is a stable key. */
const inline = (parts: ReadonlyArray<Inline>): ReactNode =>
  parts.map((part, at) => {
    switch (part.kind) {
      case 'text':
        return <Fragment key={at}>{part.text}</Fragment>
      case 'code':
        return (
          <code key={at} className="rounded-sm bg-muted px-1 py-px font-mono text-[0.92em] break-words">
            {part.text}
          </code>
        )
      case 'strong':
        return <strong key={at}>{inline(part.children)}</strong>
      case 'em':
        return <em key={at}>{inline(part.children)}</em>
      case 'link':
        return (
          <a
            key={at}
            href={part.href}
            target="_blank"
            rel="noreferrer noopener"
            className="underline underline-offset-2 hover:text-ring"
          >
            {inline(part.children)}
          </a>
        )
    }
  })

const blocks = (list: ReadonlyArray<Block>): ReactNode =>
  list.map((block, at) => {
    switch (block.kind) {
      case 'paragraph':
        return (
          <p key={at} className="whitespace-pre-line">
            {inline(block.content)}
          </p>
        )
      case 'heading':
        return (
          <p key={at} className="font-semibold">
            {inline(block.content)}
          </p>
        )
      case 'quote':
        return (
          <blockquote key={at} className="border-l-2 pl-2.5 whitespace-pre-line text-muted-foreground">
            {inline(block.content)}
          </blockquote>
        )
      case 'code':
        return (
          <pre key={at} className="overflow-x-auto rounded-md bg-muted px-2.5 py-2 font-mono text-2xs">
            {block.text}
          </pre>
        )
      case 'rule':
        return <hr key={at} />
      case 'list': {
        const items = block.items.map((item, index) => (
          <li key={index} className="pl-0.5">
            <span className="whitespace-pre-line">{inline(item.content)}</span>
            {item.nested.length > 0 ? <div className="mt-1 flex flex-col gap-1">{blocks(item.nested)}</div> : null}
          </li>
        ))
        return block.ordered ? (
          <ol key={at} start={block.start} className="flex list-decimal flex-col gap-1 pl-5">
            {items}
          </ol>
        ) : (
          <ul key={at} className="flex list-disc flex-col gap-1 pl-4 marker:text-muted-foreground">
            {items}
          </ul>
        )
      }
    }
  })

export const MarkdownText = memo(function MarkdownText({text}: {readonly text: string}) {
  return <div className="flex min-w-0 flex-col gap-2 [overflow-wrap:anywhere]">{blocks(parseMarkdown(text))}</div>
})
