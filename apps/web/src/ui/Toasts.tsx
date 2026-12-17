import {X} from 'lucide-react'
import {useStore} from '../lib/store.ts'
import {IconButton} from './Button.tsx'
import {dismiss, toasts} from './toast.ts'

export function Toasts() {
  const list = useStore(toasts)
  return (
    <div className="toasts" role="status" aria-live="polite">
      {list.map(t => (
        <div key={t.id} className={`toast toast-${t.tone}`}>
          <div>
            <p className="toast-title">{t.title}</p>
            {t.detail && <p className="toast-detail">{t.detail}</p>}
          </div>
          <IconButton label="Dismiss" onClick={() => dismiss(t.id)}>
            <X size={14} />
          </IconButton>
        </div>
      ))}
    </div>
  )
}
