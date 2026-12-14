// Every page, both languages: loads without script errors, passes axe
// (no serious or critical issues), has its language twin, no sideways scroll.
import { test, expect } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { SLUGS } from '../src/lib/routes'

const pages = SLUGS.flatMap((s) => [`/${s ? s + '/' : ''}`, `/si/${s ? s + '/' : ''}`])

for (const p of pages) {
  test(`page ${p}`, async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    const res = await page.goto(p)
    expect(res?.status()).toBe(200)
    await expect(page.locator('html')).toHaveAttribute('lang', p.startsWith('/si/') ? 'si' : 'en')
    await expect(page.locator('h1')).toHaveCount(1)
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(overflow, 'horizontal overflow').toBeLessThanOrEqual(0)
    const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()
    const bad = axe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
    expect(bad.map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([])
    expect(errors).toEqual([])
  })
}

test('language switch keeps the page', async ({ page, isMobile }) => {
  test.skip(!!isMobile, 'same links on phone, sheet tested below')
  await page.goto('/security/')
  await page.locator('header a[lang="si"]').first().click()
  await expect(page).toHaveURL(/\/si\/security\/$/)
})

test('phone menu opens and closes with Escape', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'phone only')
  await page.goto('/')
  await page.getByRole('button', { name: /menu/i }).click()
  await expect(page.locator('dialog[open]')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('dialog[open]')).toHaveCount(0)
})
