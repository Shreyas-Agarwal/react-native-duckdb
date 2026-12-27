import type { Int64, UInt64 } from 'react-native-nitro-modules'

export type DuckDBConfig = Record<string, string>
// Int64 and UInt64 are both a bigint in JavaScript.
export type DuckDBValue = null | boolean | number | Int64 | UInt64 | string | ArrayBuffer
export type DuckDBNamedParams = Record<string, DuckDBValue>

/**
 * The buffers belong to the result, so treat them as read-only: a change also shows up in
 * `toRows()`. They stay valid for as long as your code holds on to them.
 */
export interface NumericColumn {
  data: ArrayBuffer
  /** One byte per row: 1 for a value, 0 for NULL. */
  validity: ArrayBuffer
  /**
   * Which typed array `data` is for: int8, int16, int32, uint8, uint16, uint32, float32, float64,
   * bigint64 or biguint64.
   */
  dtype: string
}
/** Numbers and booleans, text, or the values of a BLOB column. */
export type ColumnData = NumericColumn | (string | null)[] | (ArrayBuffer | null)[]

export type BatchCommand = { query: string; params?: DuckDBValue[] }
export type BatchResult = { rowsAffected: number }
export type AttachOptions = { readOnly?: boolean; type?: string }
export type CloseOptions = { force?: boolean }
export type ConnectionInfo = { count: number; ids: string[] }
export type StreamingOptions = { bufferSize?: number }
export type AppenderOptions = { flushEvery?: number }
export interface ExecuteOptions {
  onProgress?: (percentage: number) => void
}
