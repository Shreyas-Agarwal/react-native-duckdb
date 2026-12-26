import { Platform } from 'react-native'
import { HybridDuckDB } from 'react-native-duckdb'
import { BENCHMARK_CATEGORY } from './TestRegistry'
import { TestRunner } from './TestRunner'

const ROUNDS = 3

// Runs the benchmarks several times, because one round on a phone says little: other apps
// and heat change the timings. The result is text to share, and belongs in docs/baseline.md.
export async function createBenchmarkReport(onRound: (round: number, of: number) => void) {
  const rounds = []
  for (let round = 1; round <= ROUNDS; round++) {
    onRound(round, ROUNDS)
    const results = await TestRunner.runCategory(BENCHMARK_CATEGORY)
    rounds.push(results.map(({ name, status, error, logs }) => ({ name, status, error, logs })))
  }

  const { Manufacturer, Model } = Platform.constants as { Manufacturer?: string; Model?: string }
  const report = {
    device: Platform.OS === 'android' ? `${Manufacturer} ${Model}` : 'iOS',
    osVersion: String(Platform.Version),
    duckdbVersion: HybridDuckDB.version,
    debugBuild: __DEV__,
    rounds,
  }
  return JSON.stringify(report, null, 1)
}
