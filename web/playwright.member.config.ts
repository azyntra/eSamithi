import { defineConfig, devices } from '@playwright/test'

// The member website for iPhone (docs/MEMBER-PWA-REQUIREMENTS.md §10.1), run in
// WebKit — Safari's engine — at iPhone 13 and iPhone SE sizes against a
// deployed host. The testbed by default; never production.
//   E2E_MEMBER_CODE=… E2E_MEMBER_NIC=… E2E_MEMBER_PIN=… npx playwright test -c playwright.member.config.ts
const baseURL = process.env.E2E_MEMBER_URL || 'https://console.esamithi.com/iphone/'

export default defineConfig({
  testDir: './e2e-member',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : [['list']],
  use: { baseURL, trace: 'retain-on-failure', screenshot: 'only-on-failure', locale: 'en-GB' },
  projects: [
    { name: 'iphone-13', use: { ...devices['iPhone 13'] } },
    { name: 'iphone-se', use: { ...devices['iPhone SE'] } },
    // Chromium has a fake microphone, which the recording tests need
    {
      name: 'chrome-android',
      testMatch: /(secretary|member-actions)\.spec/,
      use: { ...devices['Pixel 7'], channel: process.env.PW_CHANNEL || undefined, permissions: ['microphone'], launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] } }
    }
  ]
})
