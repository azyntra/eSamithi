import { defineConfig } from '@playwright/test'

// SITE_URL points the tests at a running site (e.g. the dev server with a
// local platform behind it). Without it they run against `astro preview`.
const url = process.env.SITE_URL || 'http://localhost:4321'
export default defineConfig({
  testDir: 'tests',
  timeout: 45_000,
  fullyParallel: true,
  reporter: [['list']],
  use: { baseURL: url, channel: process.env.PW_CHANNEL || undefined },
  webServer: process.env.SITE_URL ? undefined : { command: 'npx astro preview --port 4321', url, reuseExistingServer: true },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1366, height: 860 } } },
    { name: 'phone', use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } }
  ]
})
