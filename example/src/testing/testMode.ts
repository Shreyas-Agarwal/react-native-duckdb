import { Platform } from 'react-native'
import { HybridDuckDB } from 'react-native-duckdb'
import { registerLocalHttpTests } from '../tests/localhttp.test'
import { registerOldDatabaseTests } from '../tests/olddatabase.test'
import { BENCHMARK_CATEGORY, TestRegistry } from './TestRegistry'
import { TestRunner } from './TestRunner'

interface Config {
  internet: boolean
  benchmarks: boolean
}

// Runs the suite without any tapping and reports each step to example/device-tests/run.mjs.
// Every report is awaited, so the script knows which test was running if the app dies.
export async function runTestMode(server: string, onProgress: (text: string) => void) {
  const report = async (event: object) => {
    const response = await fetch(`${server}/events`, {
      method: 'POST',
      body: JSON.stringify(event),
    })
    if (!response.ok) throw new Error(`The test server answered ${response.status}`)
  }

  try {
    const config: Config = await (await fetch(`${server}/config`)).json()
    registerLocalHttpTests(server)
    registerOldDatabaseTests(server)

    const all = TestRegistry.getAllTests()
    const planned = all.filter(
      (test) =>
        (config.internet || !test.needsInternet) &&
        (config.benchmarks || test.category !== BENCHMARK_CATEGORY)
    )
    await report({
      type: 'start',
      osVersion: String(Platform.Version),
      duckdbVersion: HybridDuckDB.version,
      planned: planned.length,
      skipped: all
        .filter((test) => !planned.includes(test))
        .map((test) => `${test.category}: ${test.name}`),
    })

    for (const [index, test] of planned.entries()) {
      const { category, name } = test
      onProgress(`${index + 1} of ${planned.length}\n${category}: ${name}`)
      await report({ type: 'test-start', category, name })
      const { status, durationMs, error, logs } = await TestRunner.runTest(test)
      // Benchmarks report their timings as logs.
      const timings = category === BENCHMARK_CATEGORY ? logs : undefined
      await report({ type: 'test-end', category, name, status, durationMs, error, timings })
    }
    await report({ type: 'done' })
    onProgress('Finished')
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e)
    onProgress(`Stopped: ${error}`)
    await report({ type: 'error', error }).catch(() => {})
  }
}
