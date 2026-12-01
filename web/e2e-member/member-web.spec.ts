import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

// The iPhone member website end to end (docs/MEMBER-PWA-REQUIREMENTS.md §10.1).
// The member's sign-in comes from the environment, so none is committed.
const CODE = process.env.E2E_MEMBER_CODE || ''
const NIC = process.env.E2E_MEMBER_NIC || ''
const PIN = process.env.E2E_MEMBER_PIN || ''

const tap = async (page: Page, text: string) => {
  await page.getByText(text, { exact: true }).last().click()
}

async function signIn(page: Page): Promise<void> {
  await page.goto('./')
  // A first visit in mobile Safari shows the install steps once
  const ok = page.getByText('හරි', { exact: true }).or(page.getByText('OK', { exact: true }))
  await page.getByText('EN', { exact: true }).first().waitFor()
  if (await ok.count()) await ok.last().click()
  await tap(page, 'EN')
  await tap(page, 'Get Started')
  await page.getByRole('textbox').first().fill(CODE)
  await tap(page, 'Find samithi')
  await tap(page, 'Continue')
  await tap(page, 'I already have a PIN')
  await page.getByRole('textbox').first().fill(NIC)
  for (const d of PIN) await tap(page, d)
  await tap(page, 'Log in')
  await expect(page.getByText(/^Hello,/)).toBeVisible()
}

async function scan(page: Page): Promise<string[]> {
  await page.waitForLoadState('networkidle').catch(() => undefined)
  await page.waitForTimeout(800)
  const r = await new AxeBuilder({ page }).exclude('[aria-disabled="true"]').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
  return r.violations.map((v) => `${v.id} (${v.nodes.length}) — ${v.help}`)
}

test.describe('member website', () => {
  test.skip(!CODE || !NIC || !PIN, 'set E2E_MEMBER_CODE, E2E_MEMBER_NIC and E2E_MEMBER_PIN')

  test('installable: manifest, icon and iOS tags', async ({ page, request }) => {
    await page.goto('./')
    const manifest = await page.locator('link[rel=manifest]').getAttribute('href')
    expect(manifest).toBeTruthy()
    const res = await request.get(new URL(manifest!, page.url()).href)
    expect(res.ok()).toBeTruthy()
    const m = await res.json()
    expect(m.display).toBe('standalone')
    expect(await page.locator('link[rel=apple-touch-icon]').count()).toBe(1)
    expect(await page.locator('meta[name=viewport]').getAttribute('content')).toContain('viewport-fit=cover')
  })

  test('sign in keeps the token out of page storage and survives a reopen', async ({ page, context }) => {
    await signIn(page)
    const cookies = await context.cookies()
    const session = cookies.find((c) => /esm_m_/.test(c.name))
    expect(session, 'a sign-in cookie is set').toBeTruthy()
    expect(session!.httpOnly).toBe(true)
    expect(session!.sameSite).toBe('Strict')
    const stored = await page.evaluate(() => Object.values(localStorage).join(' '))
    expect(stored).not.toMatch(/[0-9a-f]{64}/)

    // Next day: a new tab, nothing in memory, still signed in without the PIN
    const again = await context.newPage()
    await again.goto('./')
    await expect(again.getByText(/^Hello,/)).toBeVisible()
  })

  test('the member tabs open', async ({ page }) => {
    await signIn(page)
    for (const [tab, heading] of [['My Money', 'My Money'], ['Notices', 'Notices'], ['Puruka', 'Puruka'], ['Me', 'App']] as const) {
      await page.getByRole('tab', { name: tab }).or(page.getByText(tab, { exact: true }).last()).first().click()
      await expect(page.getByText(heading, { exact: true }).first()).toBeVisible()
    }
    await expect(page.getByText('Add to Home Screen', { exact: true })).toBeVisible()
  })

  test('accessibility: Home, Money, Notices and Me in English and Sinhala', async ({ page }) => {
    await signIn(page)
    const found: string[] = []
    for (const lang of ['EN', 'සිං'] as const) {
      if (lang === 'සිං') {
        await page.goto('./me')
        await page.getByText('සිං', { exact: true }).last().click()
      }
      for (const path of ['./', './money', './notices', './me']) {
        await page.goto(path)
        for (const v of await scan(page)) found.push(`${lang} ${path}: ${v}`)
      }
    }
    expect(found, found.join('\n')).toEqual([])
  })

  test('sign out ends the session and removes the cookie', async ({ page, context }) => {
    await signIn(page)
    await page.goto('./me')
    const out = page.getByText('Sign out', { exact: true }).last()
    await out.scrollIntoViewIfNeeded()
    await out.click()
    await page.getByText('Sign out', { exact: true }).last().click() // the confirmation
    await expect(page.getByText('I already have a PIN', { exact: true })).toBeVisible()
    expect((await context.cookies()).filter((c) => /esm_m_/.test(c.name))).toEqual([])
  })
})
