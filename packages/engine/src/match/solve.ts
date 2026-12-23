// Damped least squares with a prior: finds the values that explain what a picture shows, stays near the
// starting values where the picture says nothing, and never takes a step that makes the fit worse.

export interface Variable {
  readonly key: string
  readonly start: number
  /** The value now, when it is not where the prior has its middle. */
  readonly now?: number
  readonly min: number
  readonly max: number
  /** How far the value may plausibly be from the start (one standard deviation of the prior). */
  readonly spread: number
  /** The change used to measure its effect. */
  readonly step: number
}

/** Residuals in standard deviations: the fit minimises the sum of their squares. */
export type Residuals = Float64Array

/** Two variables that usually change in proportion: `a·Δfirst − b·Δsecond` is around 0, in standard deviations. */
export interface Link {
  readonly first: number
  readonly second: number
  readonly a: number
  readonly b: number
}

export interface Problem {
  readonly variables: ReadonlyArray<Variable>
  readonly links?: ReadonlyArray<Link>
  readonly residuals: (values: ReadonlyArray<number>) => Residuals
  /** The change of the residuals per unit of one variable, when the caller knows it better than a difference. */
  readonly column?: (values: ReadonlyArray<number>, index: number, base: Residuals) => Residuals | undefined
}

export interface Solution {
  readonly values: number[]
  readonly cost: number
  readonly rounds: number
  /** 0..1 for each variable: how much of what is known about it comes from the picture. */
  readonly known: number[]
}

/** Solves (A + diag) x = b by Cholesky. A is n×n and symmetric; null when it is not positive. */
export function solveSymmetric(a: Float64Array, b: Float64Array, n: number): Float64Array | null {
  const l = Float64Array.from(a),
    x = Float64Array.from(b)
  for (let j = 0; j < n; j++) {
    let d = l[j * n + j]!
    for (let k = 0; k < j; k++) d -= l[j * n + k]! ** 2
    if (!(d > 0)) return null
    d = Math.sqrt(d)
    l[j * n + j] = d
    for (let i = j + 1; i < n; i++) {
      let s = l[i * n + j]!
      for (let k = 0; k < j; k++) s -= l[i * n + k]! * l[j * n + k]!
      l[i * n + j] = s / d
    }
  }
  for (let i = 0; i < n; i++) {
    let s = x[i]!
    for (let k = 0; k < i; k++) s -= l[i * n + k]! * x[k]!
    x[i] = s / l[i * n + i]!
  }
  for (let i = n - 1; i >= 0; i--) {
    let s = x[i]!
    for (let k = i + 1; k < n; k++) s -= l[k * n + i]! * x[k]!
    x[i] = s / l[i * n + i]!
  }
  return x
}

const sumOfSquares = (r: ArrayLike<number>) => {
  let sum = 0
  for (let i = 0; i < r.length; i++) sum += r[i]! ** 2
  return sum
}

export function solve(problem: Problem, rounds: number, from?: ReadonlyArray<number>): Solution {
  const {variables, residuals, links = []} = problem,
    n = variables.length
  const clamp = (v: number, i: number) => Math.min(variables[i]!.max, Math.max(variables[i]!.min, v))
  const prior = (values: ReadonlyArray<number>) =>
    variables.reduce((sum, {start, spread}, i) => sum + ((values[i]! - start) / spread) ** 2, 0) +
    links.reduce((sum, link) => sum + apart(link, values) ** 2, 0)
  const apart = ({first, second, a, b}: Link, values: ReadonlyArray<number>) =>
    a * (values[first]! - variables[first]!.start) - b * (values[second]! - variables[second]!.start)
  let values = variables.map((v, i) => clamp(from?.[i] ?? v.start, i))
  let base = residuals(values)
  let cost = sumOfSquares(base) + prior(values)
  let damping = 1e-3,
    done = 0,
    normal = new Float64Array(n * n)
  for (let round = 0; round < rounds; round++) {
    const columns = variables.map((variable, i) => {
      const known = problem.column?.(values, i, base)
      if (known) return known
      const step = values[i]! + variable.step > variable.max ? -variable.step : variable.step
      const moved = residuals(values.map((v, k) => (k === i ? v + step : v)))
      const column = new Float64Array(base.length)
      for (let k = 0; k < column.length; k++) column[k] = (moved[k]! - base[k]!) / step
      return column
    })
    normal = new Float64Array(n * n)
    const gradient = new Float64Array(n)
    for (let i = 0; i < n; i++) {
      const a = columns[i]!
      for (let j = i; j < n; j++) {
        const b = columns[j]!
        let sum = 0
        for (let k = 0; k < a.length; k++) sum += a[k]! * b[k]!
        normal[i * n + j] = normal[j * n + i] = sum
      }
      let sum = 0
      for (let k = 0; k < a.length; k++) sum += a[k]! * base[k]!
      gradient[i] = -sum - (values[i]! - variables[i]!.start) / variables[i]!.spread ** 2
    }
    const pull = new Float64Array(n * n)
    for (const link of links) {
      const {first, second, a, b} = link,
        off = apart(link, values)
      gradient[first]! -= a * off
      gradient[second]! += b * off
      pull[first * n + first]! += a * a
      pull[second * n + second]! += b * b
      pull[first * n + second]! -= a * b
      pull[second * n + first]! -= a * b
    }
    const before = cost
    for (let attempt = 0; attempt < 5; attempt++) {
      // A variable at its limit that wants to go further is left out, so that the others make up for it.
      const free = variables.map(
        (v, i) => !((values[i]! <= v.min && gradient[i]! < 0) || (values[i]! >= v.max && gradient[i]! > 0)),
      )
      const system = new Float64Array(n * n),
        right = new Float64Array(n)
      for (let i = 0; i < n; i++) {
        const own = 1 / variables[i]!.spread ** 2
        for (let j = 0; j < n; j++) if (free[i] && free[j]) system[i * n + j] = normal[i * n + j]! + pull[i * n + j]!
        system[i * n + i] = free[i] ? (normal[i * n + i]! + pull[i * n + i]! + own) * (1 + damping) : 1
        right[i] = free[i] ? gradient[i]! : 0
      }
      const step = solveSymmetric(system, right, n)
      if (step) {
        const next = values.map((v, i) => clamp(v + step[i]!, i))
        const moved = residuals(next),
          price = sumOfSquares(moved) + prior(next)
        if (price < cost) {
          values = next
          base = moved
          cost = price
          damping = Math.max(1e-5, damping / 5)
          break
        }
      }
      damping = Math.max(damping, 1e-3) * 8
    }
    done = round + 1
    if (!(before - cost > 0.003 * before)) break
  }
  return {values, cost, rounds: done, known: knowledge(normal, variables)}
}

/** What the picture adds to the prior of each variable, with all others unknown too. */
function knowledge(normal: Float64Array, variables: ReadonlyArray<Variable>): number[] {
  const n = variables.length,
    system = Float64Array.from(normal)
  for (let i = 0; i < n; i++) system[i * n + i]! += 1 / variables[i]!.spread ** 2
  return variables.map(({spread}, i) => {
    const unit = new Float64Array(n)
    unit[i] = 1
    const row = solveSymmetric(system, unit, n)
    return row ? Math.max(0, 1 - Math.sqrt(Math.max(0, row[i]!)) / spread) : 0
  })
}
