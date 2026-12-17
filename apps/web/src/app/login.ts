import {Store} from '../lib/store.ts'

/** Set when the one-time login code from `exh ui` was rejected (expired or reused). */
export const loginError = new Store<string | null>(null)
