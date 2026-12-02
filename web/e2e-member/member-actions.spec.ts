import { appendFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { signIn, signInOnce, tap } from './helpers'

// What members do, not only read (docs/MEMBER-PWA-REQUIREMENTS.md §10.1). These
// write real records (a Puruka post, an agenda, a suggestion), so they run only
// against a local database:
//   E2E_MEMBER_WRITES=1, the E2E_SECRETARY_* sign-in, and a second society on
//   the same server where the same NIC and PIN work: E2E_SECOND_CODE, E2E_SECOND_NAME
const CODE = process.env.E2E_SECRETARY_CODE || ''
const NIC = process.env.E2E_SECRETARY_NIC || ''
const PIN = process.env.E2E_SECRETARY_PIN || ''
const SECOND = process.env.E2E_SECOND_CODE || ''
const SECOND_NAME = process.env.E2E_SECOND_NAME || ''

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAIAAAACUFjqAAAAEklEQVR4nGP8z4APMOGVHbHSAEEsAROxCnMTAAAAAElFTkSuQmCC', 'base64')

test.describe('what members do', () => {
  test.skip(!process.env.E2E_MEMBER_WRITES || !CODE, 'writes records: local databases only')
  test.use({ serviceWorkers: 'block' })
  test.beforeEach(async ({ page }, info) => signInOnce(page, info.project.name, CODE, NIC, PIN))

  test('a payment opens its receipt', async ({ page }) => {
    await page.goto('./money')
    await page.getByText(/500\.00/).last().click()
    await expect(page).toHaveURL(/receipt\/income\/\d+/)
    await expect(page.getByText(/INC-\d+/).first()).toBeVisible()
  })

  test('a Puruka post with a photo', async ({ page }) => {
    const title = `E2E chair ${Date.now()}`
    await page.goto('./puruka-new')
    await tap(page, 'Next')
    const picker = page.waitForEvent('filechooser')
    await tap(page, 'Add photo')
    await (await picker).setFiles([{ name: 'chair.png', mimeType: 'image/png', buffer: PNG }])
    await expect(page.getByRole('button', { name: 'Delete' })).toBeVisible()
    await tap(page, 'Next')
    await page.getByRole('textbox').first().fill(title)
    await tap(page, 'Furniture')
    await tap(page, 'Next')
    await page.getByRole('textbox').first().fill('1500')
    const phone = page.getByRole('textbox').last()
    if (!(await phone.inputValue())) await phone.fill('0771234567')
    const posted = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/puruka'))
    await tap(page, 'Post to Puruka')
    expect((await posted).ok()).toBeTruthy()
  })

  test('an agenda suggestion; the text survives a failed send', async ({ page }) => {
    await page.goto('./meeting-records/secretary')
    await tap(page, 'Add Agenda')
    await page.getByRole('textbox').first().fill(`E2E agenda ${Date.now()}`)
    await tap(page, 'Continue')
    await expect(page).toHaveURL(/draft\/\d+/)
    const id = new URL(page.url()).pathname.match(/draft\/(\d+)/)![1]
    const picker = page.waitForEvent('filechooser')
    await tap(page, 'From gallery')
    await (await picker).setFiles([{ name: 'page.png', mimeType: 'image/png', buffer: PNG }])
    await expect(page.getByText(/^1 pages?$/).first()).toBeVisible()
    await tap(page, 'Publish')
    await page.getByRole('button', { name: /Publish/ }).last().click()
    await page.getByRole('button', { name: /Publish$/ }).last().click()
    await expect(page.getByText('Agenda published', { exact: true })).toBeVisible()

    await page.goto(`./meeting-records/${id}/comments`)
    const box = page.getByRole('textbox').last()
    await box.fill('Please discuss the well')
    await page.route('**/comments', (r) => (r.request().method() === 'POST' ? r.abort() : r.continue()))
    await page.getByRole('button', { name: 'Send' }).click()
    await expect(box).toHaveValue('Please discuss the well')
    await page.unroute('**/comments')
    await page.getByRole('button', { name: 'Send' }).click()
    await expect(page.getByText('Please discuss the well', { exact: true })).toBeVisible()
    await expect(box).toHaveValue('')
  })

  test('two societies: each keeps its own sign-in and records', async ({ page, context }) => {
    test.skip(!SECOND, 'set E2E_SECOND_CODE and E2E_SECOND_NAME')
    await page.goto('./me')
    await tap(page, 'Add another samithi')
    await tap(page, 'Get Started')
    await page.getByRole('textbox').first().fill(SECOND)
    await tap(page, 'Find samithi')
    await tap(page, 'Continue')
    await tap(page, 'I already have a PIN')
    await page.getByText('NIC number', { exact: true }).waitFor()
    if (await page.getByRole('textbox').count()) await page.getByRole('textbox').first().fill(NIC)
    for (const d of PIN) await tap(page, d)
    await tap(page, 'Log in')
    await expect(page.getByText(/Second Society Member/).first()).toBeVisible()
    expect((await context.cookies()).filter((c) => /esm_m_/.test(c.name))).toHaveLength(2)
    await page.goto('./money')
    await page.waitForTimeout(2000)
    await expect(page.getByText(/500\.00/)).toHaveCount(0)

    // Back to the first society: no PIN, its own records again
    await page.goto('./me')
    await expect(page.getByText(SECOND_NAME, { exact: true }).first()).toBeVisible()
    await page.getByRole('button').filter({ hasText: CODE }).or(page.getByText('Local Test Society', { exact: true })).last().click()
    await page.goto('./money')
    await expect(page.getByText(/500\.00/).first()).toBeVisible()
  })

  test('the keyboard never covers the box being typed in', async ({ page }) => {
    await page.goto('./report')
    const box = page.getByRole('textbox').last()
    await box.waitFor()
    // Stand in for the on-screen keyboard: 300 px of the page is covered
    await page.evaluate(() => {
      const vv = window.visualViewport!
      const full = window.innerHeight
      Object.defineProperty(vv, 'height', { configurable: true, get: () => full - 300 })
    })
    await box.focus()
    await page.evaluate(() => window.visualViewport!.dispatchEvent(new Event('resize')))
    await page.waitForTimeout(400)
    const seen = await page.evaluate(() => ({ bottom: document.activeElement!.getBoundingClientRect().bottom, visible: window.innerHeight - 300, root: document.getElementById('root')!.style.height }))
    expect(seen.root).toBe(`${seen.visible}px`)
    expect(seen.bottom).toBeLessThanOrEqual(seen.visible)
    // It closes: the page gets its full height back
    await page.evaluate(() => {
      delete (window.visualViewport as unknown as { height?: number }).height
      ;(document.activeElement as HTMLElement).blur()
      window.visualViewport!.dispatchEvent(new Event('resize'))
    })
    await page.waitForTimeout(300)
    expect(await page.evaluate(() => document.getElementById('root')!.style.height)).toBe('')
  })
})

test('a new version waits until typing is finished', async ({ page }, info) => {
  test.skip(!process.env.E2E_MEMBER_WRITES || !process.env.E2E_SW_FILE || !CODE || info.project.name !== 'chrome-android', 'local, Chromium only: E2E_SW_FILE = the served sw.js')
  await signIn(page, CODE, NIC, PIN)
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null)
  await page.goto('./report')
  const box = page.getByRole('textbox').last()
  await box.fill('half a message')
  // The server now has a newer service worker (the served copy of the built site)
  appendFileSync(process.env.E2E_SW_FILE!, `\n// newer ${Date.now()}`)
  await page.evaluate(async () => { await (await navigator.serviceWorker.getRegistration())!.update() })
  await page.waitForTimeout(8000)
  await expect(page.getByText('A new version is available', { exact: true })).toHaveCount(0)
  await box.fill('')
  await expect(page.getByText('A new version is available', { exact: true })).toBeVisible()
})
