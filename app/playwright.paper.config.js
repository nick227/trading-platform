import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: './e2e', testMatch: 'manual-paper.spec.js', workers: 1,
  use: { baseURL: 'http://127.0.0.1:5189', headless: true, screenshot: 'only-on-failure' },
  webServer: { command: 'npm run build && npm run preview -- --host 127.0.0.1 --port 5189 --strictPort', url: 'http://127.0.0.1:5189', reuseExistingServer: false }
})
