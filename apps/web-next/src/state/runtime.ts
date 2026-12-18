import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import {Atom} from 'effect/reactivity'
import {defaultSocketUrl, resolveBackend, type Backend} from '~/rpc/config'
import {ExhClient, layerSocket} from '~/rpc/ExhClient'
import {signIn, type Access} from '~/rpc/signIn'

const randomLabel = () => {
  const bytes = new Uint8Array(4)
  globalThis.crypto.getRandomValues(bytes)
  return `web.${[...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('')}`
}

export const CLIENT_LABEL = randomLabel()

export const configuredBackend = (): Backend =>
  resolveBackend({
    search: globalThis.location?.search ?? '',
    origin: globalThis.location?.origin ?? 'http://127.0.0.1',
    env: {
      backend: import.meta.env.VITE_EXH_BACKEND,
      url: import.meta.env.VITE_EXH_RPC_URL,
      serialization: import.meta.env.VITE_EXH_SERIALIZATION,
    },
    dev: import.meta.env.DEV,
  })

export const layerFor = (backend: Backend): Layer.Layer<ExhClient> => {
  if (backend._tag === 'socket') return layerSocket(backend)
  // resolveBackend picks the fake only in development. DEV is a constant in a build, so the fake
  // and its import are left out of it.
  return import.meta.env.DEV
    ? Layer.unwrap(Effect.promise(() => import('~/fake/layer')).pipe(Effect.map(module => module.layerBrowser)))
    : Layer.effect(ExhClient, Effect.die(new globalThis.Error('The fake daemon is only in development builds.')))
}

export const BACKEND = configuredBackend()

// Only the daemon that serves the page can sign it in. A socket somewhere else answers for itself.
const signsIn = BACKEND._tag === 'socket' && BACKEND.url === defaultSocketUrl(globalThis.location?.origin ?? '')

export const accessAtom = Atom.keepAlive(Atom.make(signsIn ? signIn : Effect.succeed<Access>('granted')))

export const clientLayerAtom = Atom.keepAlive(Atom.readable(() => layerFor(BACKEND)))

export const exhRuntime = Atom.runtime(get => get(clientLayerAtom))
