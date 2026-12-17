// Export files (with the licence notices the daemon returns), save the project,
// reset or close the session.
import {Download} from 'lucide-react'
import {useState} from 'react'
import {fileUrl, run} from '../../api/http.ts'
import {act, inflight} from '../../lib/edit.ts'
import {bytes} from '../../lib/format.ts'
import {openSession} from '../../lib/route.ts'
import {useSessionInfo} from '../../lib/use-session.ts'
import {useDaemonStatus} from '../../lib/use-status.ts'
import {Button} from '../../ui/Button.tsx'
import {Choices} from '../../ui/Fields.tsx'
import {Section} from '../../ui/Section.tsx'
import {toast, toastError} from '../../ui/toast.ts'
import {PanelHeader} from './common.tsx'
import {useCatalog} from './data.ts'

type Format = 'glb' | 'obj' | 'animation' | 'csv' | 'maps' | 'faceMaps' | 'assembly' | 'project'
interface Result {
  path: string
  format: string
  bytes: number
  notices: string[]
  glb?: {meshes: number; skins: number; joints: number[]; materials: number}
}

const TEXTURED = new Set(['glb', 'maps', 'assembly'])

export function ExportPanel({session}: {session: string}) {
  const formats = useCatalog<{id: Format; name: string}>(session, 'exports')
  const info = useSessionInfo(session)
  const {data: status} = useDaemonStatus()
  const [format, setFormat] = useState<Format>('glb')
  const [resolution, setResolution] = useState('1024')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<Result | null>(null)
  const [savePath, setSavePath] = useState('')
  const defaultSave = info?.savedPath ?? (status ? `${status.home}/exports/${session}/${session}.humanoit` : '')

  const exportNow = async () => {
    setBusy(true)
    setResult(null)
    inflight.set(n => n + 1)
    try {
      const input = TEXTURED.has(format) ? {format, resolution: Number(resolution)} : {format}
      setResult((await run('export', input, {session})) as Result)
    } catch (error) {
      toastError(error)
    } finally {
      inflight.set(n => n - 1)
      setBusy(false)
    }
  }

  const save = async () => {
    const path = (savePath || defaultSave).trim()
    if (!path) return
    const r = await act(session, 'session.save', {path})
    if (r) toast('Project saved', r.path)
  }

  return (
    <div className="panel">
      <PanelHeader title="Export" />
      <Section title="File">
        <Choices
          label="Format"
          wrap
          value={format}
          onChange={setFormat}
          options={formats.map(f => ({value: f.id, label: f.name}))}
        />
        {TEXTURED.has(format) && (
          <Choices
            label="Texture size"
            value={resolution}
            onChange={setResolution}
            options={['512', '1024', '2048', '4096'].map(r => ({value: r, label: r}))}
          />
        )}
        <Button variant="primary" disabled={busy} onClick={exportNow}>
          {busy ? 'Exporting…' : 'Export'}
        </Button>
        {result && (
          <div className="export-result" role="status">
            {result.notices.length > 0 && (
              <div className="notice">
                <p className="notice-title">Licence notice: keep it with the file</p>
                {result.notices.map(n => (
                  <p key={n}>{n}</p>
                ))}
              </div>
            )}
            <p className="mono export-path">{result.path}</p>
            <p className="muted">
              {bytes(result.bytes)}
              {result.glb
                ? `, ${result.glb.meshes} meshes, ${result.glb.skins} skin${result.glb.skins === 1 ? '' : 's'}, ${result.glb.joints[0] ?? 0} joints`
                : ''}
            </p>
            <a className="btn btn-default" href={fileUrl(result.path, true)} download>
              <Download size={14} aria-hidden />
              <span>Download</span>
            </a>
          </div>
        )}
      </Section>
      <Section title="Project">
        <div className="field">
          <label htmlFor="save-path">Save as .humanoit</label>
          <input
            id="save-path"
            className="mono"
            value={savePath}
            placeholder={defaultSave}
            onChange={e => setSavePath(e.target.value)}
            spellCheck={false}
          />
          <p className="field-help">An absolute path on this computer. Reopen it later as a new session.</p>
        </div>
        <Button onClick={save}>Save project</Button>
      </Section>
      <Section title="Session" open={false}>
        <p className="panel-help">
          Reset replaces the character with its preset (undoable). Closing parks the session on disk; it resumes when
          opened again.
        </p>
        <div className="inline-form">
          <Button
            onClick={() => {
              if (confirm('Replace this character with a fresh preset? You can undo it.'))
                void act(session, 'session.reset', {})
            }}
          >
            Reset to preset
          </Button>
          <Button
            variant="quiet"
            onClick={async () => {
              if (await act(session, 'session.close', {name: session})) openSession(null)
            }}
          >
            Close session
          </Button>
        </div>
      </Section>
    </div>
  )
}
