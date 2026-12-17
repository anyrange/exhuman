// A collapsible group in the inspector (native <details>: keyboard and screen
// reader support for free).
import type {ReactNode} from 'react'

export function Section({
  title,
  children,
  open = true,
  aside,
}: {
  title: string
  children: ReactNode
  open?: boolean
  aside?: ReactNode
}) {
  return (
    <details className="section" open={open}>
      <summary>
        <span className="section-title">{title}</span>
        {aside && (
          <span className="section-aside" onClick={e => e.preventDefault()}>
            {aside}
          </span>
        )}
      </summary>
      <div className="section-body">{children}</div>
    </details>
  )
}

export function Empty({title, children, action}: {title: string; children?: ReactNode; action?: ReactNode}) {
  return (
    <div className="empty">
      <p className="empty-title">{title}</p>
      {children && <div className="empty-body">{children}</div>}
      {action}
    </div>
  )
}
