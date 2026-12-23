// Character jobs run sequentially and must leave room for the editor, even
// when the host Python would otherwise start a worker on every CPU.
export function conversionEnv(env = process.env) {
  return {...env, OPENBLAS_NUM_THREADS: '1', VECLIB_MAXIMUM_THREADS: '1', MKL_NUM_THREADS: '1', OMP_NUM_THREADS: '1'}
}

// Set only after the isolated import test has loaded every required package.
// Other tools and child processes keep their own Python configuration.
let selected: string | undefined
export function useCharacterPython(python: string) {
  selected = python
}
export function verifiedPython() {
  const override = process.env.EXH_CHARACTER_PYTHON
  if (!override || selected === override) return selected
}
