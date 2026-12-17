// Shown on the home screen when the character files are not installed.
import {useDaemonStatus} from '../../lib/use-status.ts'

export function SetupNotice() {
  const {data} = useDaemonStatus()
  if (!data?.setup || data.setup.ready) return null
  return (
    <section className="setup-notice" role="alert">
      <h2>Install the character files first</h2>
      <p>
        exhuman needs MetaHuman body, head and groom files that Epic Games publishes under the Unreal Engine EULA. Only
        you can accept those terms, so this is done in a terminal:
      </p>
      <pre>
        <code>exh setup{'\n'}exh setup --accept-terms</code>
      </pre>
      <p className="muted">
        {data.setup.missing?.length ? `Missing: ${data.setup.missing.join(', ')}.` : data.setup.error} This page updates
        once they are installed.
      </p>
    </section>
  )
}
