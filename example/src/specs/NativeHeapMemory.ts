import type { TurboModule } from 'react-native'
import { TurboModuleRegistry } from 'react-native'

// The memory that native code, such as DuckDB and this library, has allocated right now, in bytes.
// JavaScript objects are not in it. Only Android has this module.
export interface Spec extends TurboModule {
  allocated(): number
  // Watches allocated() on its own thread until stopWatching(), which returns the highest value.
  startWatching(): void
  stopWatching(): number
}

export default TurboModuleRegistry.get<Spec>('HeapMemory')
