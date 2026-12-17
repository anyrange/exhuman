// Pieces shared by the panels.
import {Pin} from 'lucide-react'
import type {ReactNode} from 'react'
import {Empty} from '../../ui/Section.tsx'

export function PanelHeader({title, children}: {title: string; children?: ReactNode}) {
  return (
    <div className="panel-header">
      <h2>{title}</h2>
      {children && <div className="panel-header-aside">{children}</div>}
    </div>
  )
}

export function Loading({what}: {what: string}) {
  return <p className="panel-loading">Reading {what}…</p>
}

export function LoadError({error}: {error: {message: string; hint?: string | undefined}}) {
  return <Empty title={error.message}>{error.hint}</Empty>
}

export function PinToggle({
  pinned,
  label,
  onToggle,
  disabled,
}: {
  pinned: boolean
  label: string
  onToggle: () => void
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      className={`pin ${pinned ? 'is-pinned' : ''}`}
      aria-pressed={pinned}
      aria-label={pinned ? `Unpin ${label}` : `Pin ${label}`}
      title={
        pinned
          ? 'Pinned: a solver target. Click to let the solver move it.'
          : 'Solved from the pins. Click to pin at this value.'
      }
      disabled={disabled}
      onClick={onToggle}
    >
      <Pin size={13} fill={pinned ? 'currentColor' : 'none'} />
    </button>
  )
}

export function groupBy<T>(list: T[], key: (item: T) => string): [string, T[]][] {
  const out = new Map<string, T[]>()
  for (const item of list) {
    const k = key(item)
    if (!out.has(k)) out.set(k, [])
    out.get(k)!.push(item)
  }
  return [...out]
}

/** "skinTileWidth" → "Skin tile width" for keys without labels. */
export function humanize(key: string): string {
  const words = key
    .replace(/^b(?=[A-Z])/, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
  return words.charAt(0).toUpperCase() + words.slice(1)
}
