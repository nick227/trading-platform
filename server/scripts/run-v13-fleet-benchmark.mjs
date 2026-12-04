import { runFleetCapacityBenchmarks, runFleetHistoricalValidation } from '../src/testing/fleetBenchmarkRunner.js'

const validation = await runFleetHistoricalValidation({ sessionsCount: 60 })
const capacity = await runFleetCapacityBenchmarks()

console.log(JSON.stringify({ validation, capacity }, null, 2))
