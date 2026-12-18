import {inheritedTables} from './worker-tables.ts'
import type {NodeProbeGlobal} from '../types/engine.ts'

declare const DedicatedWorkerGlobalScope: (abstract new () => object) | undefined

// Workers and the editor share the same data contract. Never import a local
// asset directly into a browser bundle.
const url = '/api/humanoit/epic-tables'
async function readTables() {
  if ((globalThis as NodeProbeGlobal).process?.versions?.node) {
    const loader = '../../../setup/epic-data.mjs'
    return (await import(/* @vite-ignore */ loader)).loadTables()
  }
  const response = await fetch(url, {credentials: 'same-origin', cache: 'no-store'})
  if (!response.ok || !response.headers.get('content-type')?.includes('application/json'))
    throw Error('Local character data unavailable')
  return response.json()
}

// A dedicated worker can receive its first message while module evaluation
// is suspended at an await, before the importing module installs onmessage.
// Finish the local read during worker startup. The UI thread stays async.
function workerTables() {
  if (inheritedTables) return inheritedTables
  const request = new XMLHttpRequest()
  request.open('GET', url, false)
  request.send()
  if (request.status !== 200 || !request.getResponseHeader('Content-Type')?.includes('application/json'))
    throw Error('Local character data unavailable')
  return JSON.parse(request.responseText)
}

const inWorker = typeof DedicatedWorkerGlobalScope !== 'undefined' && globalThis instanceof DedicatedWorkerGlobalScope
export default inWorker ? workerTables() : await readTables()
