// Small form controls: colour, select, toggle, segmented choice.
import clsx from 'clsx'
import {useEffect, useId, useRef, useState, type ReactNode} from 'react'

export function ColorField({
  label,
  value,
  onChange,
  disabled,
  placeholder,
}: {
  label: string
  value: string | null
  onChange: (hex: string) => void
  disabled?: boolean
  placeholder?: string
}) {
  const id = useId()
  const [text, setText] = useState(value ?? '')
  const picker = useRef<HTMLInputElement>(null)
  const latest = useRef({value, onChange})
  latest.current = {value, onChange}
  useEffect(() => setText(value ?? ''), [value])
  // The native picker reports every move as `input`; `change` fires once when
  // a colour is chosen, which is the edit we send.
  useEffect(() => {
    const el = picker.current
    if (!el) return
    const onPick = () => {
      if (el.value !== latest.current.value) latest.current.onChange(el.value)
    }
    el.addEventListener('change', onPick)
    return () => el.removeEventListener('change', onPick)
  }, [])
  const valid = /^#[0-9a-fA-F]{6}$/.test(text)
  return (
    <div className="field field-color">
      <label htmlFor={id}>{label}</label>
      <div className="color-input">
        <input
          ref={picker}
          type="color"
          aria-label={`${label} picker`}
          value={/^#[0-9a-fA-F]{6}$/.test(text) ? text.toLowerCase() : '#808080'}
          disabled={disabled}
          onChange={e => setText(e.target.value)}
        />
        <input
          id={id}
          className="mono"
          value={text}
          placeholder={placeholder}
          disabled={disabled}
          spellCheck={false}
          aria-invalid={!valid && text !== ''}
          onChange={e => setText(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter' && valid && text !== value) onChange(text.toLowerCase())
          }}
          onBlur={() => {
            if (valid && text.toLowerCase() !== value?.toLowerCase()) onChange(text.toLowerCase())
          }}
        />
      </div>
    </div>
  )
}

export function SelectField({
  label,
  value,
  options,
  onChange,
  disabled,
  hideLabel,
}: {
  label: string
  value: string
  options: {value: string; label: string}[]
  onChange: (v: string) => void
  disabled?: boolean
  hideLabel?: boolean
}) {
  const id = useId()
  return (
    <div className={clsx('field', hideLabel && 'field-bare')}>
      <label htmlFor={id} className={clsx(hideLabel && 'sr-only')}>
        {label}
      </label>
      <select id={id} value={value} disabled={disabled} onChange={e => onChange(e.target.value)}>
        {options.map(o => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  )
}

export function Toggle({
  label,
  checked,
  onChange,
  disabled,
}: {
  label: ReactNode
  checked: boolean
  onChange: (v: boolean) => void
  disabled?: boolean
}) {
  return (
    <label className={clsx('toggle', disabled && 'is-disabled')}>
      <input
        type="checkbox"
        role="switch"
        checked={checked}
        disabled={disabled}
        onChange={e => onChange(e.target.checked)}
      />
      <span className="toggle-track" aria-hidden />
      <span>{label}</span>
    </label>
  )
}

/** A row of mutually exclusive choices (radio semantics, arrow keys move). */
export function Choices<T extends string>({
  label,
  value,
  options,
  onChange,
  wrap,
}: {
  label: string
  value: T | null
  options: {value: T; label: ReactNode; title?: string}[]
  onChange: (v: T) => void
  wrap?: boolean
}) {
  return (
    <div className={clsx('choices', wrap && 'choices-wrap')} role="radiogroup" aria-label={label}>
      {options.map(o => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          title={o.title}
          className={clsx('choice', o.value === value && 'is-on')}
          onClick={() => onChange(o.value)}
          onKeyDown={e => {
            const i = options.findIndex(x => x.value === o.value)
            const next = e.key === 'ArrowRight' ? options[i + 1] : e.key === 'ArrowLeft' ? options[i - 1] : undefined
            if (next) {
              e.preventDefault()
              onChange(next.value)
              ;(
                (e.currentTarget as HTMLElement)[
                  e.key === 'ArrowRight' ? 'nextElementSibling' : 'previousElementSibling'
                ] as HTMLElement | null
              )?.focus()
            }
          }}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}
