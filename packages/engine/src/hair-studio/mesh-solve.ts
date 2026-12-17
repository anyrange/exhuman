// @ts-nocheck -- phase-1 untyped; remove when typed (batch B14)
// The editor needs its opener connection to Companion. Only the threaded
// solver needs an isolated window. Its one-job channel never leaves this site.
export function meshSolve(mesh, params, progress, signal) {
  const base = import.meta.env.BASE_URL + 'hair-solver/'
  const job = {id: 1, mesh, params}
  const direct = window.crossOriginIsolated
  const id = crypto.randomUUID()
  const port = direct
    ? new Worker(base + 'solver-worker.js', {type: 'module'})
    : new BroadcastChannel('humanoit.mesh.' + id)
  let timer, cancel
  return new Promise((resolve, reject) => {
    const fail = message => reject(Error(message))
    cancel = () => fail('Solve cancelled')
    signal.addEventListener('abort', cancel)
    window.addEventListener('pagehide', cancel)
    function start() {
      clearTimeout(timer)
      timer = setTimeout(() => fail('Hair solve timed out. Try a simpler mesh.'), 180000)
      if (direct) {
        const transfers = [mesh.positions.buffer, mesh.indices.buffer]
        if (mesh.triangleUv) transfers.push(mesh.triangleUv.buffer, mesh.baseColorTex.rgba8.buffer)
        port.postMessage(job, transfers)
      } else port.postMessage(job)
    }
    port.onmessage = ({data}) => {
      if (data.type === 'ready' && !direct) start()
      if (data.type === 'progress') progress(data.percent)
      if (data.type === 'done') resolve(data.groom)
      if (data.type === 'error') fail(data.error)
    }
    port.onmessageerror = () => fail('Could not transfer the hair mesh.')
    if (direct) {
      port.onerror = e => fail(e.message || 'Hair worker failed.')
      start()
    } else {
      timer = setTimeout(() => fail('Hair window did not start. Close other editor tabs and reload.'), 12000)
      // Open synchronously on the user's approval click. Isolation severs
      // window.opener, so the channel carries progress, cancellation and data.
      if (!window.open(base + 'solve.html#' + id, '_blank', 'popup,width=390,height=215'))
        fail('Allow pop-ups for this editor and approve the shape again.')
    }
  }).finally(() => {
    clearTimeout(timer)
    signal.removeEventListener('abort', cancel)
    window.removeEventListener('pagehide', cancel)
    if (direct) port.terminate()
    else {
      port.postMessage({type: 'stop'})
      port.close()
    }
  })
}
