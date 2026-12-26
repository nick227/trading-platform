import '@testing-library/jest-dom'
import { configure } from '@testing-library/react'

// Routes are lazy-loaded chunks; under a loaded CI runner the first render of a route can take over the default
// 1 s, which made the shell tests flaky. Async queries wait up to 4 s (they still return as soon as the UI is there).
configure({ asyncUtilTimeout: 4000 })
