// A 60 Hz compositor, a 30 Hz clip or a paused tab is not a GPU timer.
// Measure submission separately and poll completed GPU queries without
// blocking. On devices with no timer query, check for outstanding work.
import type {WebGLRenderer} from 'three'
import type {FrameStats, TimerQueryExtension} from '../types/studio.ts'

export function pressureController() {
  let pressure = 0,
    over = 0,
    under = 0,
    severe = 0
  return {
    sample(cpu: number, gpu: number | null, late: boolean | null): number {
      // Timer queries and fences are issued every third frame. A fast
      // submission between observations says nothing about GPU headroom.
      // CPU overruns still count immediately, even without a GPU result.
      if (gpu == null && late == null && cpu <= 8.1) return pressure
      const ms = Math.max(cpu, gpu || 0)
      // Reserve the last step for sustained GPU overload on HiDPI
      // displays. A shader compile or CPU-only edit must not trigger it.
      if (pressure === 3 && gpu != null) {
        severe = gpu > 9.5 ? severe + 1 : Math.max(0, severe - 1)
        if (severe >= 8) {
          pressure = 4
          severe = 0
        }
      } else if (pressure !== 3) severe = 0
      if (late || ms > 8.1) {
        under = 0
        if (++over >= 4) {
          if (pressure < 3) pressure++
          over = 0
        }
      } else if (ms < 5.8) {
        over = Math.max(0, over - 1)
        if (++under >= 60) {
          pressure = Math.max(0, pressure - 1)
          under = 0
        }
      } else {
        under = 0
        over = Math.max(0, over - 1)
      }
      return pressure
    },
  }
}

export function frameBudget(renderer: WebGLRenderer, stats: FrameStats) {
  const gl = renderer.getContext() as WebGL2RenderingContext,
    ext = gl.getExtension('EXT_disjoint_timer_query_webgl2') as TimerQueryExtension | null
  const controller = pressureController(),
    pool: WebGLQuery[] = [],
    pending: WebGLQuery[] = []
  let current: WebGLQuery | null | undefined,
    fence: WebGLSync | null | undefined,
    previous = -Infinity,
    pressure = 0,
    tick = 0
  Object.assign(stats, {targetMs: 1000 / 120, cpuMs: 0, gpuMs: null, pressure: 0, scale: 1})
  function begin(dragging = false): number {
    const now = performance.now(),
      elapsed = now - previous
    previous = now
    let late: boolean | null = null,
      gpu: number | null = null
    if (fence) {
      late = gl.getSyncParameter(fence, gl.SYNC_STATUS) === gl.UNSIGNALED
      gl.deleteSync(fence)
      fence = null
    }
    if (ext && pending.length) {
      const invalid = gl.getParameter(ext.GPU_DISJOINT_EXT)
      while (pending.length && (invalid || gl.getQueryParameter(pending[0], gl.QUERY_RESULT_AVAILABLE))) {
        const q = pending.shift()!
        if (!invalid) gpu = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6
        pool.push(q)
      }
      if (gpu != null) stats.gpuMs = gpu
    }
    const active = elapsed < 85
    if (active) {
      pressure = controller.sample(stats.cpuMs, gpu, late)
      if (ext && ++tick % 3 === 0 && pending.length < 4 && !gl.getQuery(ext.TIME_ELAPSED_EXT, gl.CURRENT_QUERY)) {
        current = pool.pop() || gl.createQuery()
        if (current) gl.beginQuery(ext.TIME_ELAPSED_EXT, current)
      }
    }
    return active || dragging ? pressure : 0
  }
  function end(start: number): void {
    if (current) {
      gl.endQuery(ext!.TIME_ELAPSED_EXT)
      pending.push(current)
      current = null
    } else if (!ext && ++tick % 3 === 0) fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
    stats.cpuMs = performance.now() - start
  }
  function dispose(): void {
    if (fence) gl.deleteSync(fence)
    for (const q of [...pool, ...pending]) gl.deleteQuery(q)
  }
  return {begin, end, dispose}
}
