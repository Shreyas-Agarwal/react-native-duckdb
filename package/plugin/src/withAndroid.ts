import { ConfigPlugin, withGradleProperties } from '@expo/config-plugins'
import type { DuckDBPluginProps } from './types'

export const withAndroidExtensions: ConfigPlugin<DuckDBPluginProps> = (config, props) => {
  const values: Record<string, string | undefined> = {
    RNDuckDB_extensions: props.extensions?.join(','),
    RNDuckDB_buildFromSource: props.buildFromSource?.toString(),
    RNDuckDB_downloadUrl: props.downloadUrl,
  }
  return withGradleProperties(config, (config) => {
    // Remove what an earlier prebuild wrote
    config.modResults = config.modResults.filter(
      (item) => !(item.type === 'property' && item.key in values)
    )
    for (const [key, value] of Object.entries(values)) {
      if (value) config.modResults.push({ type: 'property', key, value })
    }
    return config
  })
}
