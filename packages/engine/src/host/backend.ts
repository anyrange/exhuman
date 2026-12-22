// The handlers behind the engine RPC (`transport.ts`), written against the page's `EngineApi`.
import {
  ENGINE_PROTOCOL,
  FeatureUnavailable,
  type Crop,
  type EngineFailure,
  type Side,
  type Vec3,
  type Viewpoint,
} from '@exhuman/contracts'
import * as Effect from 'effect/Effect'
import * as Stream from 'effect/Stream'
import type {EditorState as DocumentState} from '../types/state.ts'
import type {CapturedStill} from './Capture.ts'
import type {EngineApi} from './page-api.ts'
import {classifyEngineError, jsonSafeState, type EngineRpcBackend} from './transport.ts'

function asVec3(values: readonly number[] | undefined, fallback: Vec3): Vec3 {
  if (!values || values.length < 3) return fallback
  const x = values[0]
  const y = values[1]
  const z = values[2]
  if (x === undefined || y === undefined || z === undefined) return fallback
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return fallback
  return [x, y, z]
}

const VALID_CROPS = new Set<Crop>([
  'full',
  'far',
  'head',
  'eyes',
  'mouth',
  'torso',
  'hips',
  'handPair',
  'hands',
  'legs',
  'feet',
])

const VALID_SIDES = new Set<Side>(['both', 'left', 'right'])

function normalizeViewpoint(camera: CapturedStill['camera']): Viewpoint {
  const crop: Crop = VALID_CROPS.has(camera.crop as Crop) ? (camera.crop as Crop) : 'full'
  const side: Side = VALID_SIDES.has(camera.side as Side) ? (camera.side as Side) : 'both'
  const up = camera.up !== undefined ? asVec3(camera.up, [0, 1, 0]) : undefined
  const depth = typeof camera.depth === 'number' && Number.isFinite(camera.depth) ? camera.depth : undefined
  const gate = typeof camera.gate === 'number' && Number.isFinite(camera.gate) ? camera.gate : undefined
  return {
    position: asVec3(camera.position, [0, 1, 3]),
    target: asVec3(camera.target, [0, 1, 0]),
    crop,
    side,
    ...(up !== undefined ? {up} : {}),
    ...(depth !== undefined ? {depth} : {}),
    ...(gate !== undefined ? {gate} : {}),
  }
}

function projectFileName(rawName: unknown): string {
  const base = typeof rawName === 'string' && rawName.trim().length > 0 ? rawName.trim() : 'character'
  const slug = base.replace(/[^\w.-]+/g, '-').toLowerCase() || 'character'
  return slug.endsWith('.exhuman') ? slug : `${slug}.exhuman`
}

function readRenderer(ctx: EngineApi['ctx']): {readonly renderer: string; readonly vendor: string} {
  const gl = ctx.stage.renderer.getContext()
  const ext = gl.getExtension('WEBGL_debug_renderer_info')
  return {
    renderer: String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER)),
    vendor: String(gl.getParameter(ext ? ext.UNMASKED_VENDOR_WEBGL : gl.VENDOR)),
  }
}

type RunCommand = (api: EngineApi, command: string, input: unknown) => Promise<unknown>

/** The RPC handlers of a page whose engine started. */
export function createBackend(api: EngineApi, runCommand: RunCommand): EngineRpcBackend {
  const attempt = <A>(stage: EngineFailure['stage'], fn: () => Promise<A>, command?: string) =>
    Effect.tryPromise({try: fn, catch: error => classifyEngineError(error, stage, command)})

  return {
    hello: () =>
      attempt('start', async () => ({
        protocol: ENGINE_PROTOCOL,
        ...readRenderer(api.ctx),
        version: String(api.version),
      })),
    idle: () => attempt('command', () => api.idle()),
    getDocument: () =>
      attempt('command', async () => {
        await api.idle()
        return {state: jsonSafeState(api.snapshot())}
      }),
    // The daemon only sends back what `getDocument` returned.
    restoreDocument: state => attempt('restore', () => api.restore(jsonSafeState(state) as unknown as DocumentState)),
    resetDocument: preset => attempt('command', () => api.reset(preset), 'session.reset'),
    runCommand: (command, input) =>
      attempt(
        'command',
        async () => {
          const output = await runCommand(api, command, input)
          return {output: output === undefined ? null : (JSON.parse(JSON.stringify(output)) as unknown)}
        },
        command,
      ),
    renderStill: request =>
      attempt(
        'render',
        async () => {
          const {format, width, height, bytes, camera, settling} = await api.render(request)
          return {image: {format, width, height, bytes}, camera: normalizeViewpoint(camera), settling}
        },
        'render',
      ),
    renderSheet: request =>
      attempt(
        'render',
        async () => {
          const tiles = request.tiles.map(tile => ({label: tile.label, bytes: tile.image.bytes}))
          const {format, width, height, bytes} = await api.sheet(tiles, request)
          return {format, width, height, bytes}
        },
        'render.sheet',
      ),
    exportFile: (format, resolution) =>
      format === 'animation' && !api.ctx.s.rig
        ? Effect.fail(
            new FeatureUnavailable({
              feature: 'export animation',
              reason: "Animation export needs a character rig, which is built in the editor's Pose → Rig step.",
              hint: 'Use export glb for a rigged model in the current pose.',
            }),
          )
        : attempt(
            'export',
            async () => {
              const {name, bytes, notices} = await api.exportFile(format, {resolution})
              return {name, bytes, notices}
            },
            'export',
          ),
    exportGame: request =>
      attempt('export', () => api.exportGame(request), 'export').pipe(
        Effect.map(({levels, ...game}) => Stream.fromIterable(levels.map(level => ({...game, ...level})))),
        Stream.unwrap,
        // One level per frame, however small.
        Stream.rechunk(1),
      ),
    saveProject: () =>
      attempt(
        'project',
        async () => {
          const {name, bytes} = await api.saveProject()
          return {name: projectFileName(name), bytes}
        },
        'session.save',
      ),
    openProject: bytes => attempt('project', () => api.openProject(bytes), 'session.open'),
  }
}

/** The RPC handlers of a page whose engine did not start: every call fails with the reason. */
export function createFailedBackend(cause: unknown): EngineRpcBackend {
  const failed = () => Effect.fail(classifyEngineError(cause, 'start'))
  return {
    hello: failed,
    idle: failed,
    getDocument: failed,
    restoreDocument: failed,
    resetDocument: failed,
    runCommand: failed,
    renderStill: failed,
    renderSheet: failed,
    exportFile: failed,
    exportGame: () => Stream.fromEffect(failed()),
    saveProject: failed,
    openProject: failed,
  }
}
