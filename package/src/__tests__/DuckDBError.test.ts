import { describe, expect, it } from '@jest/globals'
import { DuckDBError } from '../DuckDBError'

describe('DuckDBError.fromError', () => {
  it('returns an existing DuckDBError unchanged', () => {
    const error = new DuckDBError('boom')
    expect(DuckDBError.fromError(error)).toBe(error)
  })

  it('keeps the message, stack and cause of a plain Error', () => {
    const cause = new Error('disk full')
    const error = new Error('write failed', { cause })
    const wrapped = DuckDBError.fromError(error)

    expect(wrapped).toBeInstanceOf(DuckDBError)
    expect(wrapped.name).toBe('DuckDBError')
    expect(wrapped.message).toBe('write failed')
    expect(wrapped.stack).toBe(error.stack)
    expect(wrapped.cause).toBe(cause)
  })

  it('uses a thrown string as the message', () => {
    expect(DuckDBError.fromError('no such table').message).toBe('no such table')
  })

  it('keeps any other thrown value as the cause', () => {
    const wrapped = DuckDBError.fromError({ code: 42 })
    expect(wrapped.message).toBe('Unknown DuckDB error')
    expect(wrapped.cause).toEqual({ code: 42 })
  })
})
