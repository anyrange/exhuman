// Open a session: a new character from a preset, or a saved .exhuman project.
import {useState} from 'react'
import {run} from '../../api/http.ts'
import {openSession} from '../../lib/route.ts'
import {enumOf, useCommands} from '../../lib/use-commands.ts'
import {useSessions} from '../../lib/use-session.ts'
import {Button} from '../../ui/Button.tsx'
import {Choices} from '../../ui/Fields.tsx'
import {toastError} from '../../ui/toast.ts'

const PRESETS: Record<string, {name: string; desc: string}> = {
  asian: {name: 'Petite', desc: 'The starter body with its outfit.'},
  neutral: {name: 'Neutral body', desc: 'The unmodified MetaHuman solver body.'},
}

function freeName(taken: string[]): string {
  for (let i = 1; ; i++) if (!taken.includes(`character-${i}`)) return `character-${i}`
}

export function NewSession({initialName}: {initialName?: string}) {
  const {data: commands} = useCommands()
  const {data: sessions} = useSessions()
  const presets = enumOf(commands, 'session.open', 'preset')
  const [source, setSource] = useState<'preset' | 'file'>('preset')
  const [name, setName] = useState(initialName ?? '')
  const [preset, setPreset] = useState('asian')
  const [path, setPath] = useState('')
  const [opening, setOpening] = useState(false)
  const fallback = freeName((sessions ?? []).map(s => s.name))
  const finalName = name.trim() || fallback
  const validName = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(finalName)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setOpening(true)
    try {
      await run(
        'session.open',
        source === 'file'
          ? {name: finalName, path: path.trim(), replace: true}
          : {name: finalName, preset: preset as 'asian', replace: false},
      )
      openSession(finalName)
    } catch (error) {
      toastError(error)
    } finally {
      setOpening(false)
    }
  }

  return (
    <form className="new-session" onSubmit={submit} aria-labelledby="new-session-title">
      <h2 id="new-session-title">New character</h2>
      <div className="field">
        <label htmlFor="ns-name">Session name</label>
        <input
          id="ns-name"
          value={name}
          placeholder={fallback}
          onChange={e => setName(e.target.value)}
          aria-invalid={!validName}
          spellCheck={false}
        />
        {!validName && <p className="field-error">Letters, digits, “.”, “_” or “-”, up to 64.</p>}
      </div>
      <Choices
        label="Start from"
        value={source}
        onChange={setSource}
        options={[
          {value: 'preset', label: 'A preset body'},
          {value: 'file', label: 'A project file'},
        ]}
      />
      {source === 'preset' ? (
        <fieldset className="preset-list">
          <legend className="sr-only">Preset</legend>
          {(presets.length ? presets : ['asian', 'neutral']).map(p => (
            <label key={p} className="preset-option">
              <input type="radio" name="preset" value={p} checked={preset === p} onChange={() => setPreset(p)} />
              <span className="preset-name">{PRESETS[p]?.name ?? p}</span>
              {PRESETS[p] && <span className="preset-desc">{PRESETS[p].desc}</span>}
            </label>
          ))}
        </fieldset>
      ) : (
        <div className="field">
          <label htmlFor="ns-path">Project file</label>
          <input
            id="ns-path"
            className="mono"
            value={path}
            placeholder="/Users/me/characters/hero.exhuman"
            onChange={e => setPath(e.target.value)}
            spellCheck={false}
          />
          <p className="field-help">Absolute path on this computer: .exhuman, .humanoit, .ultrahuman or .forma.</p>
        </div>
      )}
      <Button type="submit" variant="primary" disabled={opening || !validName || (source === 'file' && !path.trim())}>
        {opening ? 'Opening… (a few seconds)' : 'Open character'}
      </Button>
    </form>
  )
}
