import {Command, Redo2, Undo2} from 'lucide-react'
import {useEffect} from 'react'
import {act, inflight} from '../lib/edit.ts'
import {useStore} from '../lib/store.ts'
import {useSessionInfo} from '../lib/use-session.ts'
import {SessionSwitcher} from '../features/sessions/SessionSwitcher.tsx'
import {StatusMenu} from '../features/status/StatusMenu.tsx'
import {IconButton} from '../ui/Button.tsx'
import {Mark} from './Gates.tsx'

const typing = (el: EventTarget | null) =>
  el instanceof HTMLElement &&
  (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) &&
  (el as HTMLInputElement).type !== 'range'

export function TopBar({session, onPalette}: {session: string | null; onPalette: () => void}) {
  const info = useSessionInfo(session)
  const pending = useStore(inflight)
  const canUndo = !!info && info.undo > 0
  const canRedo = !!info && info.redo > 0

  useEffect(() => {
    if (!session) return
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'z' || typing(e.target)) return
      e.preventDefault()
      void act(session, e.shiftKey ? 'redo' : 'undo', {})
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [session])

  return (
    <header className="topbar">
      <a className="brand" href="#/" aria-label="exhuman home">
        <Mark size={18} />
        <span>exhuman</span>
      </a>
      <SessionSwitcher current={session} />
      {session && (
        <div className="topbar-group" role="group" aria-label="History">
          <IconButton label="Undo (⌘Z)" disabled={!canUndo} onClick={() => void act(session, 'undo', {})}>
            <Undo2 size={16} />
          </IconButton>
          <IconButton label="Redo (⇧⌘Z)" disabled={!canRedo} onClick={() => void act(session, 'redo', {})}>
            <Redo2 size={16} />
          </IconButton>
          <span className="topbar-rev" title="Journal revision">
            rev {info?.revision ?? '–'}
          </span>
        </div>
      )}
      <div className="topbar-spacer" />
      {(pending > 0 || info?.busy) && (
        <span className="topbar-busy" aria-live="polite">
          <span className="spinner" aria-hidden />
          Working
        </span>
      )}
      <StatusMenu />
      <button type="button" className="palette-trigger" onClick={onPalette} aria-keyshortcuts="Meta+K">
        <Command size={14} aria-hidden />
        <span>Commands</span>
        <kbd>⌘K</kbd>
      </button>
    </header>
  )
}
