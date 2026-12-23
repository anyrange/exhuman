import {useAtomSet, useAtomValue} from '@effect/atom-react'
import {useEffect, useLayoutEffect, useRef} from 'react'
import {useCommand} from '~/hooks/useCommand'
import {agentPanelAtom, paletteAtom} from '~/state/ui'

const editable = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))

export function useShortcuts(session: string, live: boolean) {
  const setPalette = useAtomSet(paletteAtom)
  const panel = useAtomValue(agentPanelAtom)
  const setPanel = useAtomSet(agentPanelAtom)
  const {invoke} = useCommand('shortcuts')
  const latest = useRef({session, live, invoke, setPalette, panel, setPanel})
  useLayoutEffect(() => {
    latest.current = {session, live, invoke, setPalette, panel, setPanel}
  })

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const {session: name, live: ready, invoke: run, setPalette: set} = latest.current
      const mod = event.metaKey || event.ctrlKey
      if (!mod) return
      const key = event.key.toLowerCase()
      if (key === 'k') {
        event.preventDefault()
        set(current => ({open: !current.open, command: undefined}))
        return
      }
      if (key === 'j' && ready) {
        event.preventDefault()
        const {panel: now, setPanel: show} = latest.current
        show({open: !now.open, focus: !now.open})
        return
      }
      if (key === 'z' && ready && !editable(event.target)) {
        event.preventDefault()
        void run(event.shiftKey ? 'redo' : 'undo', {}, {session: name})
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}
