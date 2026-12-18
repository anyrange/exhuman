// The project-state names the engine, frame, stage and context types use. `types/state.ts` (run
// F-B) owns these shapes; until it is merged they are bridges to the code that makes the values,
// so this branch type-checks on its own. Once state.ts exists, this file becomes
//   export type {CameraOptics, EditorState, Look, Viewpoint} from './state.ts'
// and nothing else changes: every other file imports these names from here.

/** The project document (`ctx.s`): bridge to the default project of `app/models.ts` `project`. */
export type EditorState = ReturnType<typeof import('../app/models.ts').project>

/** `EditorState.look`: materials, hair, outfit, light and backdrop. */
export type Look = EditorState['look']

/** A saved camera (`studio/view.ts` `readViewpoint`, `CameraTools.save`). */
export type Viewpoint = NonNullable<ReturnType<typeof import('../studio/view.ts').readViewpoint>>

/** Lens and clipping state of the camera (`studio/optics.ts` `creatorCamera`, `stage.setOptics`). */
export type CameraOptics = ReturnType<typeof import('../studio/optics.ts').creatorCamera>
