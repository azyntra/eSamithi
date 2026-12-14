// The demo form (§5.8). The checks in the browser run everywhere; sending for
// real needs a platform behind /api/enquiries, so those run only with E2E_PLATFORM=1.
import { test, expect } from '@playwright/test'

const live = !!process.env.E2E_PLATFORM

test('empty form shows inline errors and sends nothing', async ({ page }) => {
  let sent = false
  page.on('request', (r) => { if (r.url().includes('/api/enquiries')) sent = true })
  await page.goto('/demo/')
  await page.getByRole('button', { name: 'Request my demo' }).click()
  await expect(page.getByText('Please check the highlighted fields.')).toBeVisible()
  await expect(page.locator('#f-name')).toHaveAttribute('aria-invalid', 'true')
  await expect(page.locator('#f-name')).toBeFocused()
  await expect(page.locator('#e-phone')).toBeVisible()
  expect(sent).toBe(false)
})

test('a network failure keeps everything typed', async ({ page }) => {
  await page.route(/\/api\/enquiries/, (r) => r.abort())
  await page.goto('/demo/')
  await page.fill('#f-name', 'Test Person')
  await page.selectOption('#f-role', 'secretary')
  await page.fill('#f-society', 'Test Welfare Society')
  await page.fill('#f-phone', '077 123 4567')
  await page.getByRole('button', { name: 'Request my demo' }).click()
  await expect(page.getByText(/couldn’t send it/)).toBeVisible()
  await expect(page.locator('#f-society')).toHaveValue('Test Welfare Society')
})

test.describe('sending for real', () => {
  test.skip(!live, 'set E2E_PLATFORM=1 with a platform behind /api/enquiries')
  test.describe.configure({ mode: 'serial' })

  test('with JavaScript: thanks shown in place', async ({ page }, info) => {
    await page.goto('/si/demo/')
    await page.fill('#f-name', `E2E ${info.project.name} JS`)
    await page.selectOption('#f-role', 'treasurer')
    await page.fill('#f-society', 'E2E Test Society')
    await page.fill('#f-phone', '0771234567')
    await page.waitForTimeout(3200) // the bot check wants a few seconds of filling
    await page.locator('[data-submit]').click()
    await expect(page.locator('[data-done]')).toBeVisible()
    await expect(page.locator('[data-done-title]')).toContainText('E2E')
  })

  test('without JavaScript: lands on the thanks page', async ({ browser, baseURL }, info) => {
    const ctx = await browser.newContext({ javaScriptEnabled: false, baseURL })
    const page = await ctx.newPage()
    await page.goto('/demo/')
    await page.fill('#f-name', `E2E ${info.project.name} noJS`)
    await page.selectOption('#f-role', 'secretary')
    await page.fill('#f-society', 'E2E Test Society')
    await page.fill('#f-phone', '+94 77 123 4567')
    await page.locator('[data-submit]').click()
    await expect(page).toHaveURL(/\/demo\/thanks\/$/)
    await ctx.close()
  })

  test('without JavaScript, a bad phone lands on the check page', async ({ browser, baseURL }) => {
    const ctx = await browser.newContext({ javaScriptEnabled: false, baseURL })
    const page = await ctx.newPage()
    await page.goto('/demo/')
    await page.fill('#f-name', 'E2E bad phone')
    await page.selectOption('#f-role', 'secretary')
    await page.fill('#f-society', 'E2E Test Society')
    await page.fill('#f-phone', '12345')
    await page.locator('[data-submit]').click()
    await expect(page).toHaveURL(/\/demo\/check\/\?fields=phone$/)
    await ctx.close()
  })
})
