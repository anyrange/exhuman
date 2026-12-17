// A form generated from a command's JSON input schema (lib/schema-form.ts).
import type {FormField, FormValues} from '../../lib/schema-form.ts'

function hint(f: FormField): string {
  const parts: string[] = []
  if (f.kind === 'list') parts.push('Comma-separated or a JSON array')
  if (f.kind === 'record') parts.push('Key=value pairs or a JSON object')
  if (f.kind === 'json') parts.push('JSON')
  if (f.min !== undefined || f.max !== undefined) parts.push(`${f.min ?? '…'} to ${f.max ?? '…'}`)
  if (f.defaultValue !== undefined) parts.push(`Default ${JSON.stringify(f.defaultValue)}`)
  return parts.join('; ')
}

export function SchemaForm({
  fields,
  values,
  errors,
  onChange,
}: {
  fields: FormField[]
  values: FormValues
  errors: Record<string, string>
  onChange: (key: string, value: string | boolean | undefined) => void
}) {
  if (!fields.length) return <p className="muted">This command takes no input.</p>
  return (
    <div className="schema-form">
      {fields.map(f => {
        const id = `sf-${f.key}`
        const value = values[f.key]
        const help = [f.description, hint(f)]
          .filter(Boolean)
          .map(t => (/[.!?)]$/.test(t!) ? t : `${t}.`))
          .join(' ')
        return (
          <div key={f.key} className="field">
            <label htmlFor={id}>
              <span className="mono">{f.key}</span>
              {f.required && <span className="req"> required</span>}
            </label>
            {f.kind === 'boolean' ? (
              <select
                id={id}
                value={value === undefined ? '' : String(value)}
                onChange={e => onChange(f.key, e.target.value === '' ? undefined : e.target.value === 'true')}
              >
                <option value="">
                  {f.defaultValue === undefined ? 'not set' : `default (${String(f.defaultValue)})`}
                </option>
                <option value="true">true</option>
                <option value="false">false</option>
              </select>
            ) : f.kind === 'enum' ? (
              <select id={id} value={String(value ?? '')} onChange={e => onChange(f.key, e.target.value || undefined)}>
                <option value="">
                  {f.defaultValue === undefined ? 'not set' : `default (${String(f.defaultValue)})`}
                </option>
                {f.options!.map(o => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
              </select>
            ) : f.kind === 'record' || f.kind === 'json' ? (
              <textarea
                id={id}
                className="mono"
                rows={2}
                value={String(value ?? '')}
                onChange={e => onChange(f.key, e.target.value)}
                spellCheck={false}
              />
            ) : (
              <input
                id={id}
                className={f.kind === 'string' ? undefined : 'mono'}
                value={String(value ?? '')}
                list={f.options?.length ? `${id}-opts` : undefined}
                inputMode={f.kind === 'number' || f.kind === 'integer' ? 'decimal' : undefined}
                placeholder={
                  f.kind === 'color' ? '#RRGGBB' : f.defaultValue !== undefined ? String(f.defaultValue) : ''
                }
                onChange={e => onChange(f.key, e.target.value)}
                spellCheck={false}
              />
            )}
            {f.options?.length && f.kind !== 'enum' ? (
              <datalist id={`${id}-opts`}>
                {f.options.map(o => (
                  <option key={o} value={o} />
                ))}
              </datalist>
            ) : null}
            {errors[f.key] ? (
              <p className="field-error">{errors[f.key]}</p>
            ) : (
              help && <p className="field-help">{help}</p>
            )}
          </div>
        )
      })}
    </div>
  )
}
