// @ts-nocheck -- phase-1 untyped; remove when typed (batch H1)
import {starter} from '../content/starter.ts'
// Keep the saved ID stable. The launcher reads this without loading either rig.
export const names = Object.freeze(Object.fromEntries(starter.bodies.map(({id, name}) => [id, name])))
export const order = Object.freeze(Object.keys(names))
export const presetsFor = engine => (engine === 'epic' ? order : [])
export const defaultPresetFor = engine => presetsFor(engine)[0]
export const engines = {epic: 'MetaHuman', momentum: 'Momentum'}
