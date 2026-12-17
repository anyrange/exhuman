// Small display helpers.
export function relativeTime(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return ''
  const s = Math.round((now - new Date(iso).getTime()) / 1000)
  if (s < 5) return 'now'
  if (s < 60) return `${s}s ago`
  if (s < 3600) return `${Math.floor(s / 60)}m ago`
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`
  return new Date(iso).toLocaleDateString()
}

export function clockTime(iso: string): string {
  return new Date(iso).toLocaleTimeString([], {hour: '2-digit', minute: '2-digit', second: '2-digit'})
}

/** Round for display without trailing zeros. */
export function num(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '–'
  return String(Math.round(value * 10 ** digits) / 10 ** digits)
}

export function bytes(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / 1024 ** 2).toFixed(1)} MB`
}

/** "body.set waist=64" style one-liner for an input, for feeds. */
export function inputSummary(input: unknown, max = 90): string {
  if (!input || typeof input !== 'object') return input === undefined ? '' : String(input)
  const parts: string[] = []
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      for (const [k2, v2] of Object.entries(v)) parts.push(`${k2}=${typeof v2 === 'object' ? JSON.stringify(v2) : v2}`)
    } else parts.push(`${k}=${Array.isArray(v) ? v.join(',') : v}`)
  }
  const text = parts.join(' ')
  return text.length > max ? text.slice(0, max - 1) + '…' : text
}

/** Which client a command came from, in people's words. */
export function clientName(client: string | null | undefined): string {
  if (client === 'web') return 'You'
  if (client === 'cli') return 'CLI'
  if (client === 'mcp') return 'MCP agent'
  return client ? client : 'Unknown'
}

export const isAgent = (client: string | null | undefined) => !!client && client !== 'web'
