// The viewer imports its own loader and shaders. No code from a ZIP runs.
import {createPortraitLoader} from './portrait-player.js'
import {portraitPrograms} from './portrait-programs.js'
export const loadPortrait=createPortraitLoader(portraitPrograms)
