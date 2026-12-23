// A stand-in for Chrome and the engine page: a synthetic document, nothing from the character, behind the
// same RPCs the real page answers. The daemon's code above it runs as it is.
import {ENGINE_PROTOCOL, InvalidInput, type ExportedGameLevel, type GameExportRequest} from '@exhuman/contracts'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Stream from 'effect/Stream'
import type {BrowserContext} from 'playwright-core'
import * as EngineHost from '../../src/services/EngineHost.ts'
import type * as EngineTransport from '../../src/services/EngineTransport.ts'

type Document = Record<string, unknown>
type Connected = ReturnType<EngineTransport.PendingEngineConnection['awaitConnected']>

export interface StandIn {
  /** The document a page starts with, and the one a reset gives. */
  readonly document?: (preset: string) => Document
  /** Replaces parts of the browser page. */
  readonly page?: Readonly<Record<string, unknown>>
  /** Replaces the page's connection, to make it fail. */
  readonly connect?: Connected
  readonly exportGame?: (request: GameExportRequest) => Stream.Stream<ExportedGameLevel>
  readonly exportFile?: (request: {format: string; clips?: readonly string[]}) => Uint8Array
  /** Answers an engine command in place of state.set. */
  readonly command?: (command: string, input: Record<string, unknown>) => unknown
  readonly onContextClosed?: () => void
  readonly onTicketCancelled?: () => void
  /** Runs before each engine command, and may fail it or hold it up. */
  readonly beforeCommand?: (
    command: string,
    options: {readonly live?: boolean | undefined},
  ) => Effect.Effect<void, InvalidInput>
}

export const syntheticDocument = (preset: string): Document => ({
  name: 'Synthetic',
  preset,
  look: {exposure: 0, backdrop: '#202020'},
  targets: {},
})

const setPath = (document: Document, {path, value}: {path: string; value: unknown}): Document => {
  const [section = '', key = ''] = path.split('.')
  return {...document, [section]: {...(document[section] as object), [key]: value}}
}

const clientFor = (
  {
    document = syntheticDocument,
    beforeCommand = () => Effect.void,
    exportGame = () => Stream.empty,
    exportFile = () => Buffer.from('synthetic export'),
    command: answer = () => undefined,
  }: StandIn,
  preset: string,
) => {
  let current = structuredClone(document(preset))
  const handlers: Record<string, (payload: never) => Effect.Effect<unknown, unknown> | Stream.Stream<unknown>> = {
    'Engine.Idle': () => Effect.void,
    'Document.Get': () => Effect.sync(() => ({state: structuredClone(current)})),
    'Document.Restore': ({state}: {state: Document}) =>
      Effect.sync(() => {
        current = structuredClone(state)
      }),
    'Document.Reset': (payload: {preset: string}) =>
      Effect.sync(() => {
        current = structuredClone(document(payload.preset))
      }),
    'Export.Game': exportGame,
    'Export.File': (request: {format: string; clips?: readonly string[]}) =>
      Effect.sync(() => ({name: `synthetic.${request.format}`, bytes: exportFile(request), notices: []})),
    'Render.Still': () =>
      Effect.succeed({
        image: {format: 'png', width: 1, height: 1, bytes: Buffer.from('still')},
        camera: {position: [0, 1, 3], target: [0, 1, 0], up: [0, 1, 0], crop: 'full'},
        settling: false,
      }),
    'Render.Sheet': ({tiles}: {tiles: unknown[]}) =>
      Effect.succeed({format: 'png', width: tiles.length, height: 1, bytes: Buffer.from('sheet')}),
    'Render.Compare': () =>
      Effect.succeed({image: {format: 'png', width: 2, height: 1, bytes: Buffer.from('compared')}, outline: null}),
    'Project.Save': () => Effect.succeed({name: 'synthetic.exhuman', bytes: Buffer.from('synthetic project')}),
    // state.set is the only engine command these tests call.
    'Command.Run': ({command, input, live}: {command: string; input: {path: string; value: unknown}; live?: boolean}) =>
      Effect.map(beforeCommand(command, {live}), () => {
        const output = answer(command, input)
        if (output !== undefined) return {output}
        current = setPath(current, input)
        return {output: {path: input.path, value: input.value}}
      }),
  }
  return handlers as unknown as EngineTransport.EngineRpcClient
}

/** An EngineHost whose pages are synthetic. */
export const layer = (options: StandIn = {}) => {
  let preset = ''
  const page = {
    on() {},
    setDefaultTimeout() {},
    async addInitScript() {},
    async goto(url: string) {
      preset = new URL(url).searchParams.get('preset') ?? ''
    },
    ...options.page,
  }
  const context = {newPage: async () => page, close: async () => options.onContextClosed?.()}
  const connect = (session: string): Connected =>
    options.connect ??
    Effect.sync(() => ({
      session,
      hello: {protocol: ENGINE_PROTOCOL, renderer: 'none', vendor: 'none', version: '1'},
      client: clientFor(options, preset),
      isClosed: () => false,
      close: Effect.void,
    }))
  const transport: EngineTransport.EngineTransport['Service'] = {
    port: 1,
    url: 'ws://127.0.0.1:1/',
    allowOrigin: () => {},
    register: session =>
      Effect.succeed({
        session,
        bootstrap: {url: 'ws://127.0.0.1:1/', token: 'none', protocol: ENGINE_PROTOCOL},
        awaitConnected: () => connect(session),
        cancel: Effect.sync(() => options.onTicketCancelled?.()),
      }),
    activeCount: Effect.succeed(0),
    pendingCount: Effect.succeed(0),
  }
  const info = {url: 'http://127.0.0.1:1/', gpuMode: 'default' as const, serverMs: 0, browserMs: 0, chromeVersion: '0'}
  return Layer.succeed(
    EngineHost.EngineHost,
    EngineHost.EngineHost.of({
      info: () => null,
      start: Effect.succeed(info),
      transport: Effect.succeed(transport),
      // LiveSession only opens a page in it and closes it.
      newContext: Effect.succeed(context as unknown as BrowserContext),
      gpu: Effect.succeed({renderer: 'none', vendor: 'none', gpuMode: 'default' as const}),
    }),
  )
}
