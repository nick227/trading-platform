import base from './playwright.config.js'
export default { ...base, workers: 2, retries: 0, use: { ...base.use, baseURL: 'http://localhost:5189' }, webServer: { command: 'npm run dev -- --port 5189', url: 'http://localhost:5189', reuseExistingServer: false } }
