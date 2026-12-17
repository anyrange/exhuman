// The journal: undoable steps newest first, then redoable ones. Clicking a step
// moves the character to just after it (undo/redo as many steps as needed).
import clsx from 'clsx'
import {act} from '../../lib/edit.ts'
import {clientName, inputSummary, isAgent, relativeTime} from '../../lib/format.ts'
import {useCommand} from '../../lib/query.ts'
import {Empty} from '../../ui/Section.tsx'

interface Row {
  revision: number
  command: string
  client: string | null
  input: unknown
  changed: string[]
  at: string
}

export function HistoryList({session}: {session: string}) {
  const {data, loading} = useCommand(session, 'history', {limit: 200})
  if (loading) return <p className="panel-loading">Reading history…</p>
  const undo = (data?.undo ?? []) as Row[]
  const redo = (data?.redo ?? []) as Row[]
  if (!undo.length && !redo.length)
    return <Empty title="No edits yet">Every change from this window, the CLI or an agent becomes one step here.</Empty>
  // Display order: redo steps (future, dimmed) above, then the current state, then the past.
  const future = [...redo].reverse()
  return (
    <ol className="history" aria-label="Edit history, newest first">
      {future.map((row, i) => (
        <Step
          key={`r-${row.revision}-${i}`}
          row={row}
          future
          label={`Redo ${future.length - i} step${future.length - i === 1 ? '' : 's'} to here`}
          onClick={() => void act(session, 'redo', {steps: future.length - i})}
        />
      ))}
      <li className="history-now" aria-current="step">
        Current state, revision {data?.revision}
      </li>
      {undo.map((row, i) => (
        <Step
          key={`u-${row.revision}-${i}`}
          row={row}
          label={i === 0 ? 'Undo this step' : `Undo ${i + 1} steps (back to before this one)`}
          onClick={() => void act(session, 'undo', {steps: i + 1})}
        />
      ))}
    </ol>
  )
}

function Step({row, future, label, onClick}: {row: Row; future?: boolean; label: string; onClick: () => void}) {
  return (
    <li className={clsx('step', future && 'is-future', isAgent(row.client) && 'is-agent')}>
      <button
        type="button"
        onClick={onClick}
        title={label}
        aria-label={`${row.command} by ${clientName(row.client)}. ${label}`}
      >
        <span className="step-head">
          <span className="mono step-command">{row.command}</span>
          <span className="step-time">{relativeTime(row.at)}</span>
        </span>
        <span className="step-who">{clientName(row.client)}</span>
        <span className="step-input">{inputSummary(row.input)}</span>
      </button>
    </li>
  )
}
