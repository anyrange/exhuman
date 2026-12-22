import type {LibraryFitMessage, LibrarySession} from '../types/wardrobe.ts'
import {fitLibraryPiece} from './library-fit.ts'

let fitting: LibrarySession
self.onmessage = ({data: {session, item, stretch, positions}}: MessageEvent<LibraryFitMessage>) => {
  if (session) fitting = {...session, support: {triangles: session.body.triangles}}
  const input = positions ? {...fitting, frame: {...fitting.frame, positions}} : fitting
  const result = fitLibraryPiece(input, item, stretch)
  const buffers = [...Object.values(result.cut), result.base, result.contacts]
    .filter(ArrayBuffer.isView)
    .map(a => a.buffer)
  self.postMessage(result, buffers)
}
