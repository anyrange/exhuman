import {starter} from '../content/starter.ts'
// Keep the saved ID stable. The launcher reads this without loading either rig.
export const names = Object.freeze(Object.fromEntries(starter.bodies.map(({id, name}) => [id, name])))
export const order = Object.freeze(Object.keys(names))
export const presetsFor = (engine: string) => (engine === 'epic' ? order : [])
export const defaultPresetFor = (engine: string) => presetsFor(engine)[0]
export const engines = {epic: 'MetaHuman', momentum: 'Momentum'}
