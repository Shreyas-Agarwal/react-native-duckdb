import { describe, expect, it } from '@jest/globals'
import type { ExportedConfigWithProps } from '@expo/config-plugins'
import withDuckDB from '../src'
import type { DuckDBPluginProps } from '../src/types'

/** Applies the plugin, then runs one platform's step on the given file contents. */
async function run<T>(
  platform: 'android' | 'ios',
  mod: 'gradleProperties' | 'podfileProperties',
  props: DuckDBPluginProps,
  modResults: T
): Promise<T> {
  const config = withDuckDB({ name: 'app', slug: 'app' }, props)
  const mods = (config as ExportedConfigWithProps).mods as Record<string, Record<string, unknown>>
  const step = mods[platform]?.[mod] as (input: unknown) => Promise<{ modResults: T }>
  const request = { nextMod: async (c: unknown) => c }
  return (await step({ ...config, modResults, modRequest: request })).modResults
}

describe('Android', () => {
  const other = { type: 'property', key: 'hermesEnabled', value: 'true' }
  const extensions = (value: string) => ({ type: 'property', key: 'RNDuckDB_extensions', value })
  const apply = (props: DuckDBPluginProps, properties: object[]) =>
    run('android', 'gradleProperties', props, properties)

  it('writes the extension list to gradle.properties', async () => {
    const result = await apply({ extensions: ['core_functions', 'parquet'] }, [other])
    expect(result).toEqual([other, extensions('core_functions,parquet')])
  })

  it('replaces the list from an earlier prebuild', async () => {
    const result = await apply({ extensions: ['json'] }, [extensions('parquet'), other])
    expect(result).toEqual([other, extensions('json')])
  })

  it('removes an earlier list when no extensions are set', async () => {
    expect(await apply({}, [extensions('parquet'), other])).toEqual([other])
  })

  it('writes where DuckDB comes from, and replaces what was there', async () => {
    const property = (key: string, value: string) => ({ type: 'property', key, value })
    const url = property('RNDuckDB_downloadUrl', 'https://files.example.com')
    // An explicit false has to win from the setting in package.json.
    const first = await apply({ buildFromSource: false, downloadUrl: url.value }, [other])
    expect(first).toEqual([other, property('RNDuckDB_buildFromSource', 'false'), url])
    const second = await apply({ buildFromSource: true }, first)
    expect(second).toEqual([other, property('RNDuckDB_buildFromSource', 'true')])
  })
})

describe('iOS', () => {
  const key = 'zugvogel.extensions'
  const apply = (props: DuckDBPluginProps, properties: Record<string, string>) =>
    run('ios', 'podfileProperties', props, properties)

  it('writes the extension list to Podfile.properties.json', async () => {
    const result = await apply(
      { extensions: ['core_functions', 'parquet'] },
      { 'expo.jsEngine': 'hermes' }
    )
    expect(result).toEqual({ 'expo.jsEngine': 'hermes', [key]: 'core_functions,parquet' })
  })

  it('replaces the list from an earlier prebuild', async () => {
    expect(await apply({ extensions: ['json'] }, { [key]: 'parquet' })).toEqual({ [key]: 'json' })
  })

  it('leaves other properties alone when no extensions are set', async () => {
    expect(await apply({}, { 'expo.jsEngine': 'hermes' })).toEqual({ 'expo.jsEngine': 'hermes' })
  })
})
