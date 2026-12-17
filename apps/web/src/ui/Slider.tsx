// A labelled range control with a numeric field. While the person drags or
// types, it shows its own draft value and reports every change through
// `onLive`; when the gesture ends it calls `onCommit`. The server value takes
// over again once it arrives, so another client's edit is never hidden.
import clsx from 'clsx'
import {useEffect, useId, useRef, useState, type ReactNode} from 'react'
import {num} from '../lib/format.ts'

export interface SliderProps {
  label: string
  value: number | null
  min: number
  max: number
  step?: number
  unit?: string
  disabled?: boolean
  /** Small trailing content: pin toggle, fitted value. */
  extra?: ReactNode
  note?: ReactNode
  /** Highlight that this value was just changed by an agent. */
  flash?: boolean
  onLive?: (value: number) => void
  onCommit: (value: number) => void
}

function decimals(step: number) {
  const s = String(step)
  return s.includes('.') ? s.split('.')[1]!.length : 0
}

export function Slider({
  label,
  value,
  min,
  max,
  step,
  unit,
  disabled,
  extra,
  note,
  flash,
  onLive,
  onCommit,
}: SliderProps) {
  const id = useId()
  const resolvedStep = step ?? (max - min <= 5 ? 0.01 : max - min <= 50 ? 0.1 : 1)
  const [draft, setDraft] = useState<number | null>(null)
  const [text, setText] = useState<string | null>(null)
  const dragging = useRef(false)
  const settle = useRef<ReturnType<typeof setTimeout> | null>(null)
  const shown = draft ?? value ?? min

  // Release the draft when the server value catches up (or after a while).
  useEffect(() => {
    if (draft === null || dragging.current) return
    if (value !== null && Math.abs(value - draft) <= resolvedStep / 2 + 1e-9) setDraft(null)
  }, [value, draft, resolvedStep])

  const live = (v: number) => {
    setDraft(v)
    if (settle.current) clearTimeout(settle.current)
    onLive?.(v)
  }
  const commit = (v: number) => {
    dragging.current = false
    onCommit(v)
    if (settle.current) clearTimeout(settle.current)
    settle.current = setTimeout(() => setDraft(null), 2500)
  }
  const fromText = () => {
    if (text === null) return
    const n = Number(text)
    setText(null)
    if (text.trim() !== '' && Number.isFinite(n)) {
      const v = Math.min(max, Math.max(min, n))
      setDraft(v)
      commit(v)
    }
  }
  const fraction = max > min ? (shown - min) / (max - min) : 0

  return (
    <div className={clsx('slider', disabled && 'is-disabled', flash && 'is-flash')}>
      <label className="slider-label" htmlFor={id}>
        {label}
      </label>
      <div className="slider-value">
        <input
          className="slider-number"
          aria-label={`${label} value`}
          inputMode="decimal"
          disabled={disabled}
          value={text ?? num(shown, decimals(resolvedStep))}
          onChange={e => setText(e.target.value)}
          onFocus={e => e.target.select()}
          onBlur={fromText}
          onKeyDown={e => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
            if (e.key === 'Escape') setText(null)
          }}
        />
        {unit && <span className="slider-unit">{unit}</span>}
      </div>
      <div className="slider-extra">{extra}</div>
      <input
        id={id}
        className="slider-range"
        type="range"
        min={min}
        max={max}
        step={resolvedStep}
        value={shown}
        disabled={disabled}
        style={{'--fill': `${Math.max(0, Math.min(1, fraction)) * 100}%`} as React.CSSProperties}
        onPointerDown={() => {
          dragging.current = true
        }}
        onChange={e => live(Number(e.target.value))}
        onPointerUp={e => commit(Number((e.target as HTMLInputElement).value))}
        onKeyUp={e => {
          if (e.key.startsWith('Arrow') || e.key === 'Home' || e.key === 'End' || e.key.startsWith('Page'))
            commit(Number((e.target as HTMLInputElement).value))
        }}
      />
      {note && <div className="slider-note">{note}</div>}
    </div>
  )
}
