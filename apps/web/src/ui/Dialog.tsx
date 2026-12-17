// A modal built on <dialog>: focus is trapped, Escape closes, the page is inert.
import clsx from 'clsx'
import {useEffect, useRef, type ReactNode} from 'react'

export function Dialog({
  open,
  onClose,
  title,
  children,
  className,
  wide,
}: {
  open: boolean
  onClose: () => void
  title: string
  children: ReactNode
  className?: string
  wide?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (open && !el.open) el.showModal()
    if (!open && el.open) el.close()
  }, [open])
  return (
    <dialog
      ref={ref}
      className={clsx('dialog', wide && 'dialog-wide', className)}
      aria-label={title}
      onClose={onClose}
      onClick={e => {
        if (e.target === ref.current) onClose()
      }}
    >
      {open && children}
    </dialog>
  )
}
