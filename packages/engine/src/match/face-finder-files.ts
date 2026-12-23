// The files of the face finder of MediaPipe. A module of its own, so that only a match loads it.
import binaryGraph from '@mediapipe/face_mesh/face_mesh.binarypb?url'
import script from '@mediapipe/face_mesh/face_mesh.js?url'
import assetData from '@mediapipe/face_mesh/face_mesh_solution_packed_assets.data?url'
import assetLoader from '@mediapipe/face_mesh/face_mesh_solution_packed_assets_loader.js?url'
import wasmLoader from '@mediapipe/face_mesh/face_mesh_solution_simd_wasm_bin.js?url'
import wasm from '@mediapipe/face_mesh/face_mesh_solution_simd_wasm_bin.wasm?url'

export {script}
export const files: Readonly<Record<string, string>> = {
  'face_mesh.binarypb': binaryGraph,
  'face_mesh_solution_packed_assets.data': assetData,
  'face_mesh_solution_packed_assets_loader.js': assetLoader,
  'face_mesh_solution_simd_wasm_bin.js': wasmLoader,
  'face_mesh_solution_simd_wasm_bin.wasm': wasm,
}
