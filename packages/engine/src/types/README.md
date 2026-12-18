# Shared engine types

Types only: every file here must strip to nothing (`vp run check:equivalence --mode port` checks it).
Import with `import type {…} from '../types/x.ts'`, never an inline `type` modifier.

| File | Holds |
| --- | --- |
| `geometry.ts` | Typed-array aliases (`Vec3Buffer`, `QuatBuffer`, `IndexArray`, `NumericArray`), `Topology`, `SparseSkin`, `Skin4`, `MeshAttributes` |
| `frame.ts` | `BodyFrame` = `EpicFrame` \| `MomentumFrame`, `RestShape`, `HeadFrame`, `PoseResult`, `FrameOverlays` (motion, dynamics, drag previews), `RefinementPatch` |
| `engine.ts` | `EpicArchive` (the decoded archive), `EpicSolveOptions`, controls and ranges, `EngineRoot` = `EpicEngine` \| `MomentumEngine`, `PresetLibrary`, `IdentityFile`, `EngineRuntime` (`ctx.runtime`), `EpicTables`, Node probe shapes |
| `stage.ts` | `Stage` (`ctx.stage`), `Figure`, `CameraTools` (`ctx.view`), `CropId`, `Side`, `ViewId`, `LightMoodId`, `LightMood`, `PresentedLook`, `Photo` |
| `workers.ts` | `<Name>Request` / `<Name>Response` per worker; handlers take `MessageEvent<…Request>` |
| `three-ext.ts` | `userData` per object kind (`ObjectUserData`, `GeometryUserData`, `CameraUserData`, …), `Uniforms<T>` |
| `context.ts` | `ctx` by owner: `DocumentSlice`, `RuntimeSlice`, `StageSlice`, `WardrobeSlice`, `MotionSlice`; take the narrowest `Pick<…>` you read |
| `state-link.ts` | `EditorState`, `Look`, `Viewpoint`, `CameraOptics`; becomes a re-export of F-B's `state.ts` at merge |
| `ambient.d.ts` | `?raw`, `virtual:dynamic-version`, `import.meta.env` (optional: the engine also runs under Node) |

## Rules

- Names say what a value holds (`restJoints: Vec3Buffer`), interfaces for object shapes, literal unions for known id sets, `Record<string, T>` for id-keyed tables. `unknown`, never `any`, for what you cannot narrow.
- Project-state fields are referenced by indexed access (`EditorState['digits']`), so they follow `state.ts`.
- **Bridges.** `X = ReturnType<typeof import('../dir/file.ts').fn>` follows a producer another batch owns and tightens when that batch types it. Never annotate `fn` with a bridge to itself (circular). If you own a bridged producer and want to annotate its return, declare the structural shape in your `types/<batch>.ts`; the bridge then resolves to it.
- **Batch-local types** go in `types/<batch-id>.ts` (`types/B07.ts`). Do not edit the files above or another batch's file; phase 1c merges the local files into these.
- Node: the engine program does not load `@types/node` (it would retype `setTimeout` etc. for browser code). Cast `globalThis as NodeProbeGlobal`; type variable-specifier imports with `NodeFsSlice` / `NodePathSlice`.
- `three.js` types come from `@types/three`; read `userData` as `mesh.userData as ObjectUserData`.

## Checked against the code

`packages/engine/test/types/*.check.ts` (run by `vp run typecheck`) asserts these against the producing modules; each check first asserts the source side is not `any`. Checked there: `Topology`, `Skin4`, `PoseSkinTable`, the momentum frame buffers, the poser's joint arrays, epic pose ids, control groups, range settings, `athletic`, crops, views, moods, optics, `Stage`/`Figure`/`CameraTools` member sets and their inferred members, strand preview plans, the stretch worker result, the ambient modules, `userData` reads.

**Checked by reading only** (the source infers `any` until its batch types it): `EpicArchive` (from `readEpic` and the installed archive's header), `EpicFrame` and `RestShape`, `HeadFrame`, `PoseResult.skin`/`skinMatrices`/`localTRS`, `RefinementPatch`, `IdentityFile`, `PresetLibrary`, every worker protocol except the two above, the context slices.

## Deliberately loose

| Shape | Why |
| --- | --- |
| `EditorState` and friends (`state-link.ts`) | Bridged to `models.project()`, whose inferred type is narrow (`targets: {}`, `prior: null`); F-B's `state.ts` replaces it |
| `HeadFrame.brows`, `.raw`, `.layout`; `RestShape.surveyCorrection`, cages | Owned by head/epic batches (B06, B01); shapes are internal to them |
| `FrameOverlays` sub-objects (`blendPreview`, `garmentPressure`, `airToePose`, `dynamics.*` except `loads`) | Produced and read inside one batch each (B04, B12, P2 editor code) |
| `EpicSolveOptions.detail`, `measurementPreview`, `posePreview` | Built by the P2 editor code phase 2 rewrites |
| Worker payloads marked `unknown` (fit `request`, preview bake `body/model/state/items`, lock `bake/fibers/look`) | Large bags built by one batch and read by its own worker; the batch narrows them in `types/<batch>.ts` |
| `IdentityFile` optional fields | Four producers set different subsets; only `evaluate` and the rest arrays are common |
| `PresetLibrary.blend`/`previewBlend` | Signatures internal to `presets/epic.ts` (B01) |
| `ObjectUserData.exhuman`, `exhumanGarments` items | Export metadata, read by nothing in the engine |
