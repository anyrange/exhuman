import {FrameRequest, IMAGE_MIME, ViewportRequest, type Frame} from '@exhuman/contracts'
import * as Effect from 'effect/Effect'
import {AsyncResult, Atom} from 'effect/reactivity'
import * as Schema from 'effect/Schema'
import * as Stream from 'effect/Stream'
import {ExhClient} from '~/rpc/ExhClient'
import {reconnectsAtom, sessionOpensAtom} from './events'
import {CLIENT_LABEL, exhRuntime} from './runtime'

export type FrameRequestInput = typeof FrameRequest.Encoded

export const VIEWER_ID = `web-${CLIENT_LABEL.slice(4)}`

export const viewportKey = (session: string, viewer: string) => `${session}\u0000${viewer}`

const splitKey = (key: string) => {
  const [session = '', viewer = ''] = key.split('\u0000')
  return {session, viewer}
}

export const viewportRequestAtom = Atom.family((_key: string) =>
  Atom.make<FrameRequestInput>({
    view: 'front',
    width: 512,
    height: 683,
    format: 'jpeg',
    quality: 0.82,
  }),
)

const payloadFor = (key: string, request: FrameRequestInput) =>
  Schema.decodeUnknownEffect(ViewportRequest)({...splitKey(key), request})

export const viewportFramesAtom = Atom.family((key: string) =>
  exhRuntime.atom(get => {
    // A stream ends with its connection and with its session's page. Open a new one after either.
    get(reconnectsAtom)
    get(sessionOpensAtom(splitKey(key).session))
    const request = get.once(viewportRequestAtom(key))
    return Stream.unwrap(
      Effect.gen(function* () {
        const client = yield* ExhClient
        const payload = yield* payloadFor(key, request)
        return client['Viewport.Open'](payload)
      }),
    )
  }),
)

export interface FrameView {
  readonly url: string
  readonly frame: Frame
}

export const viewportImageAtom = Atom.family((key: string) =>
  Atom.make((get): AsyncResult.AsyncResult<FrameView, unknown> => {
    const result = get(viewportFramesAtom(key))
    if (!AsyncResult.isSuccess(result)) {
      return AsyncResult.isFailure(result) ? AsyncResult.failure(result.cause) : AsyncResult.initial(true)
    }
    const frame = result.value
    const blob = new Blob([new Uint8Array(frame.image.bytes)], {
      type: IMAGE_MIME[frame.image.format],
    })
    const url = URL.createObjectURL(blob)
    get.addFinalizer(() => URL.revokeObjectURL(url))
    return AsyncResult.success({url, frame})
  }),
)

export const viewportUpdateAtom = exhRuntime.fn(
  (args: {readonly key: string; readonly request: FrameRequestInput}) =>
    Effect.gen(function* () {
      const client = yield* ExhClient
      const payload = yield* payloadFor(args.key, args.request)
      yield* client['Viewport.Update'](payload)
    }),
  {concurrent: true},
)
