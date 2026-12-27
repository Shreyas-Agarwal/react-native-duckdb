// Writes a value so that values JavaScript treats as alike look different: 1 and 1n, 0 and -0,
// null and "null".
export function show(value: unknown): string {
  if (typeof value === 'string') return JSON.stringify(value)
  if (typeof value === 'bigint') return `${value}n`
  if (Object.is(value, -0)) return '-0'
  if (value instanceof ArrayBuffer) {
    const bytes = Array.from(new Uint8Array(value), (byte) => byte.toString(16).padStart(2, '0'))
    return `bytes(${bytes.join(' ')})`
  }
  if (Array.isArray(value)) return `[${value.map(show).join(', ')}]`
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1))
    return `{${entries.map(([key, item]) => `${key}: ${show(item)}`).join(', ')}}`
  }
  return String(value)
}

// Collects every difference before failing, so that one run shows all of them.
export class Checks {
  private differences: string[] = []

  equal(what: string, actual: unknown, expected: unknown) {
    if (show(actual) === show(expected)) return
    this.differences.push(`${what}: expected ${show(expected)}, got ${show(actual)}`)
  }

  throwIfDifferent() {
    if (this.differences.length > 0) throw new Error(this.differences.join('\n'))
  }
}

export async function errorFrom(call: () => unknown): Promise<string> {
  try {
    await call()
  } catch (e) {
    return e instanceof Error ? e.message : String(e)
  }
  return 'no error'
}
