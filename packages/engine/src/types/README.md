# Shared engine types

Types only: every file here strips to nothing. Import with `import type {…} from '../types/x.ts'`.

The shared shapes:

| File | Holds |
| --- | --- |
| `geometry.ts` | Typed-array aliases (`Vec3Buffer`, `QuatBuffer`, `IndexArray`, `NumericArray`), `Topology`, `SparseSkin`, `Skin4`, `MeshAttributes` |
| `frame.ts` | `BodyFrame` = `EpicFrame` \| `MomentumFrame`, `RestShape`, `HeadFrame`, `PoseResult`, `FrameOverlays`, `RefinementPatch` |
| `engine.ts` | `EpicArchive` (the decoded archive), `EpicSolveOptions`, controls and ranges, `EngineRoot` = `EpicEngine` \| `MomentumEngine`, `PresetLibrary`, `IdentityFile`, `EngineRuntime`, `EpicTables` |
| `stage.ts` | `Stage`, `Figure`, `CameraTools`, `CropId`, `Side`, `ViewId`, `LightMoodId`, `LightMood`, `PresentedLook`, `Photo` |
| `state.ts` | The project document: `EditorState`, `Look`, `Wardrobe`, `Head`, `Viewpoint`, `CameraOptics` and the rest of the saved state |
| `state-link.ts` | The four state names the files above use |
| `context.ts` | The engine session `ctx` by owner: `DocumentSlice`, `RuntimeSlice`, `StageSlice`, `WardrobeSlice`, `MotionSlice`; take the narrowest `Pick<…>` you read |
| `workers.ts` | `<Name>Request` and `<Name>Response` per worker; handlers take `MessageEvent<…Request>` |
| `three-ext.ts` | `userData` per object kind (`ObjectUserData`, `GeometryUserData`, …), `Uniforms<T>` |
| `ambient.d.ts` | `?raw`, `virtual:dynamic-version`, `import.meta.env` (optional: the engine also runs under Node) |

Every other file holds the shapes of one area, named after it (`skin.ts`, `hair-locks.ts`, `night-tops.ts`).

## Rules

- Names say what a value holds (`restJoints: Vec3Buffer`). Use interfaces for object shapes, literal unions for known id sets and `Record<string, T>` for id-keyed tables. What you cannot narrow is `unknown`, not `any`.
- Read project-state fields by indexed access (`EditorState['digits']`), so they follow `state.ts`.
- A bridge, `X = ReturnType<typeof import('../dir/file.ts').fn>`, follows the function that makes the value. Never annotate `fn` with its own bridge: that is circular.
- Files that worker programs reach say so in their header. They import neither `context.ts` nor `stage.ts` and name no DOM-only type.
- The engine program does not load `@types/node`, which would retype `setTimeout` for browser code. Cast `globalThis as NodeProbeGlobal`, and type Node imports with `NodeFsSlice` and `NodePathSlice`.
- Read three.js `userData` as `mesh.userData as ObjectUserData`.

`packages/engine/test/types/*.check.ts` compares these shapes with the modules that make them. `vp run typecheck` runs it.
