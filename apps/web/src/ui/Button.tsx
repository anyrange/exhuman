import clsx from 'clsx'
import type {ButtonHTMLAttributes, ReactNode} from 'react'

type Variant = 'default' | 'primary' | 'quiet' | 'danger'

export function Button({
  variant = 'default',
  size = 'md',
  icon,
  children,
  className,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {variant?: Variant; size?: 'sm' | 'md'; icon?: ReactNode}) {
  return (
    <button type="button" className={clsx('btn', `btn-${variant}`, size === 'sm' && 'btn-sm', className)} {...rest}>
      {icon}
      {children !== undefined && <span>{children}</span>}
    </button>
  )
}

/** An icon-only button: the label is required and doubles as the tooltip. */
export function IconButton({
  label,
  children,
  className,
  active,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {label: string; active?: boolean}) {
  return (
    <button
      type="button"
      className={clsx('icon-btn', active && 'is-active', className)}
      aria-label={label}
      title={label}
      aria-pressed={active}
      {...rest}
    >
      {children}
    </button>
  )
}
