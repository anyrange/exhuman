// The five standard views in one image (render.sheet), refreshed on changes.
import {useEffect, useState} from 'react'
import {fileUrl, run} from '../../api/http.ts'
import {onEvent} from '../../api/events.ts'
import {toastError} from '../../ui/toast.ts'

export function ContactSheet({session}: {session: string}) {
  const [path, setPath] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let alive = true
    let timer: ReturnType<typeof setTimeout> | null = null
    const render = () => {
      setBusy(true)
      run('render.sheet', {tileWidth: 384, tileHeight: 512}, {session})
        .then(r => {
          if (alive) setPath(`${fileUrl(r.path)}&v=${Date.now()}`)
        })
        .catch(toastError)
        .finally(() => alive && setBusy(false))
    }
    render()
    const off = onEvent(e => {
      if (e.session === session && e.type === 'state.changed') {
        if (timer) clearTimeout(timer)
        timer = setTimeout(render, 500)
      }
    })
    return () => {
      alive = false
      off()
      if (timer) clearTimeout(timer)
    }
  }, [session])
  return (
    <div className="sheet">
      {path ? <img src={path} alt="Contact sheet: front, three-quarter, left, back and face views" /> : null}
      {busy && <div className="viewport-wait">{path ? 'Updating sheet…' : 'Rendering five views…'}</div>}
    </div>
  )
}
