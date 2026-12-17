// ⌘K: every command the daemon knows, with a form generated from its schema,
// its JSON result, and the same call as CLI or MCP to hand to an agent.
import clsx from 'clsx'
import {ArrowLeft, Copy, Play} from 'lucide-react'
import {useEffect, useMemo, useRef, useState} from 'react'
import {runDynamic} from '../../api/http.ts'
import type {CommandInfo} from '../../api/types.ts'
import {toCli, toMcp} from '../../lib/cli.ts'
import {buildInput, fieldsFromSchema, valuesFromInput, type FormValues} from '../../lib/schema-form.ts'
import {useCommands} from '../../lib/use-commands.ts'
import {Button} from '../../ui/Button.tsx'
import {Dialog} from '../../ui/Dialog.tsx'
import {toast, toastError} from '../../ui/toast.ts'
import {SchemaForm} from './SchemaForm.tsx'

function score(c: CommandInfo, q: string): number {
  if (!q) return 1
  const name = c.name.toLowerCase()
  if (name === q) return 100
  if (name.startsWith(q)) return 50
  if (name.includes(q)) return 30
  if (c.summary.toLowerCase().includes(q)) return 10
  if (c.description?.toLowerCase().includes(q)) return 5
  return 0
}

export function CommandPalette({open, onClose, session}: {open: boolean; onClose: () => void; session: string | null}) {
  return (
    <Dialog open={open} onClose={onClose} title="Commands" wide className="palette">
      <PaletteBody session={session} onClose={onClose} />
    </Dialog>
  )
}

function PaletteBody({session}: {session: string | null; onClose: () => void}) {
  const {data: commands = []} = useCommands()
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const [chosen, setChosen] = useState<CommandInfo | null>(null)
  const search = useRef<HTMLInputElement>(null)
  const list = useMemo(
    () =>
      commands
        .filter(c => c.scope !== 'local')
        .map(c => ({c, s: score(c, query.trim().toLowerCase())}))
        .filter(x => x.s > 0)
        .sort((a, b) => b.s - a.s || a.c.name.localeCompare(b.c.name))
        .map(x => x.c),
    [commands, query],
  )
  useEffect(() => setActive(0), [query])
  useEffect(() => {
    if (!chosen) search.current?.focus()
  }, [chosen])

  if (chosen) return <CommandRunner info={chosen} session={session} onBack={() => setChosen(null)} />

  return (
    <div className="palette-body">
      <input
        ref={search}
        className="palette-search"
        placeholder="Search commands: body, hair, export, snapshot…"
        aria-label="Search commands"
        aria-controls="palette-list"
        aria-activedescendant={list[active] ? `cmd-${list[active]!.name}` : undefined}
        value={query}
        onChange={e => setQuery(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'ArrowDown') {
            e.preventDefault()
            setActive(i => Math.min(list.length - 1, i + 1))
          }
          if (e.key === 'ArrowUp') {
            e.preventDefault()
            setActive(i => Math.max(0, i - 1))
          }
          if (e.key === 'Enter' && list[active]) setChosen(list[active]!)
        }}
      />
      <ul id="palette-list" className="palette-list" role="listbox" aria-label="Commands">
        {list.map((c, i) => (
          <li
            key={c.name}
            id={`cmd-${c.name}`}
            role="option"
            aria-selected={i === active}
            className={clsx('palette-item', i === active && 'is-active')}
            onMouseMove={() => setActive(i)}
            onClick={() => setChosen(c)}
          >
            <span className="mono palette-name">{c.name}</span>
            <span className="palette-summary">{c.summary}</span>
            {!c.readOnly && c.journaled && <span className="tag">undoable</span>}
          </li>
        ))}
        {!list.length && <li className="muted palette-none">No command matches “{query}”.</li>}
      </ul>
      <p className="palette-foot">
        {list.length} of {commands.filter(c => c.scope !== 'local').length} commands. Enter to open, Esc to close.
      </p>
    </div>
  )
}

function CommandRunner({info, session, onBack}: {info: CommandInfo; session: string | null; onBack: () => void}) {
  const fields = useMemo(() => fieldsFromSchema(info.inputSchema), [info])
  const [values, setValues] = useState<FormValues>({})
  const [result, setResult] = useState<{ok: boolean; value: unknown; ms: number} | null>(null)
  const [busy, setBusy] = useState(false)
  const {input, errors} = buildInput(fields, values)
  const needsSession = info.scope === 'session' && !session
  const shownErrors = Object.fromEntries(
    Object.entries(errors).filter(([k, e]) => e !== 'required' || values[k] !== undefined),
  )

  const execute = async () => {
    setBusy(true)
    const t0 = performance.now()
    try {
      const value = await runDynamic(info.name, input, session ?? undefined)
      setResult({ok: true, value, ms: Math.round(performance.now() - t0)})
    } catch (error) {
      setResult({
        ok: false,
        value: {
          error: {
            code: (error as {code?: string}).code,
            message: (error as Error).message,
            hint: (error as {hint?: string}).hint,
          },
        },
        ms: Math.round(performance.now() - t0),
      })
      toastError(error)
    } finally {
      setBusy(false)
    }
  }
  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text)
      toast(`Copied ${what}`)
    } catch {
      toast(`Could not copy ${what}`, text)
    }
  }
  const cli = toCli(info, input, session ?? undefined)
  const mcp = JSON.stringify(toMcp(info, input, session ?? undefined), null, 2)

  return (
    <div
      className="runner"
      onKeyDown={e => {
        if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !Object.keys(errors).length) void execute()
      }}
    >
      <div className="runner-head">
        <Button size="sm" variant="quiet" icon={<ArrowLeft size={14} />} onClick={onBack}>
          All commands
        </Button>
        <h2 className="mono">{info.name}</h2>
        <span className="tag">{info.readOnly ? 'read-only' : info.journaled ? 'undoable edit' : 'action'}</span>
      </div>
      <p className="runner-summary">{info.summary}</p>
      {info.description && (
        <details className="runner-desc">
          <summary>Details</summary>
          <p>{info.description}</p>
        </details>
      )}
      {info.examples.some(e => e.input) && (
        <div className="chips runner-examples" aria-label="Examples">
          {info.examples
            .filter(e => e.input)
            .map(e => (
              <button
                key={e.cli}
                type="button"
                className="chip mono"
                onClick={() => setValues(valuesFromInput(fields, e.input!))}
              >
                {e.cli.replace(/^exh (--session \S+ )?/, '')}
              </button>
            ))}
        </div>
      )}
      <SchemaForm
        fields={fields}
        values={values}
        errors={shownErrors}
        onChange={(k, v) => setValues(vs => ({...vs, [k]: v}))}
      />
      <div className="runner-actions">
        <Button
          variant="primary"
          icon={<Play size={14} />}
          disabled={busy || needsSession || Object.keys(errors).length > 0}
          onClick={execute}
        >
          {busy ? 'Running…' : 'Run'}
        </Button>
        <Button icon={<Copy size={14} />} onClick={() => copy(cli, 'CLI command')}>
          Copy as CLI
        </Button>
        <Button icon={<Copy size={14} />} onClick={() => copy(mcp, 'MCP call')}>
          Copy as MCP call
        </Button>
        {needsSession && <span className="muted">Open a session first.</span>}
      </div>
      <pre className="runner-cli mono" aria-label="CLI equivalent">
        {cli}
      </pre>
      {result && (
        <div className={clsx('runner-result', !result.ok && 'is-error')}>
          <p className="runner-result-head">
            {result.ok ? 'Result' : 'Error'} <span className="muted">{result.ms} ms</span>
          </p>
          <pre className="mono">{JSON.stringify(result.value, null, 2)}</pre>
        </div>
      )}
    </div>
  )
}
