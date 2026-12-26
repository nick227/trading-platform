import '@testing-library/jest-dom'
import { configure } from '@testing-library/react'

// The shell tests render whole routes (auth guard → onboarding → desk). On a loaded CI runner the first render can take
// over the default 1 s, which made them flaky. Async queries wait up to 4 s (they still return as soon as the UI is there).
configure({ asyncUtilTimeout: 4000 })
