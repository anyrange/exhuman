import '@fontsource/ibm-plex-sans/latin-400.css'
import '@fontsource/ibm-plex-sans/latin-500.css'
import '@fontsource/ibm-plex-sans/latin-600.css'
import '@fontsource/ibm-plex-mono/latin-400.css'
import './styles/tokens.css'
import './styles/base.css'
import './styles/ui.css'
import './styles/shell.css'
import './styles/viewport.css'
import './styles/inspector.css'
import './styles/panels.css'
import {StrictMode} from 'react'
import {createRoot} from 'react-dom/client'
import {connect} from './api/events.ts'
import {api} from './api/http.ts'
import {App} from './app/App.tsx'
import {loginError} from './app/login.ts'

/**
 * `exh ui` opens /#login=<one-time code>&session=<name>. The fragment never
 * reaches the server; exchange the code for the session cookie, then remove it
 * from the address bar and history before anything else runs.
 */
async function login() {
  const params = new URLSearchParams(window.location.hash.slice(1))
  const code = params.get('login')
  if (!code) return
  const session = params.get('session')
  history.replaceState(null, '', `${window.location.pathname}${session ? `#/s/${encodeURIComponent(session)}` : '#/'}`)
  try {
    await api.login(code)
  } catch (error) {
    loginError.set((error as Error).message)
  }
}

await login()
void connect()
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
