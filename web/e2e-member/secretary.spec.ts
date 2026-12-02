import { expect, test, type Page } from '@playwright/test'
import { signIn, signInOnce, tap } from './helpers'

// The Secretary on the website (docs/MEMBER-PWA-REQUIREMENTS.md §6). Needs a
// member who is the society's Secretary:
//   E2E_SECRETARY_CODE=… E2E_SECRETARY_NIC=… E2E_SECRETARY_PIN=…
// Every draft made here is discarded again; E2E_SECRETARY_PUBLISH=1 (local
// databases only) also publishes one, which notifies that society's members.
// The recording tests need Chromium's fake microphone, so they run in the
// "chrome-android" project; pages and recovery also run in WebKit.
const CODE = process.env.E2E_SECRETARY_CODE || ''
const NIC = process.env.E2E_SECRETARY_NIC || ''
const PIN = process.env.E2E_SECRETARY_PIN || ''

async function photo(page: Page, name: string): Promise<{ name: string; mimeType: string; buffer: Buffer }> {
  const b64 = await page.evaluate((text) => {
    const c = document.createElement('canvas')
    c.width = 2400
    c.height = 3200
    const g = c.getContext('2d')!
    g.fillStyle = '#f6f3ea'
    g.fillRect(0, 0, 2400, 3200)
    g.fillStyle = '#223'
    g.font = '200px sans-serif'
    g.fillText(text, 200, 600)
    return c.toDataURL('image/jpeg', 0.7).split(',')[1]
  }, name)
  return { name: `${name}.jpg`, mimeType: 'image/jpeg', buffer: Buffer.from(b64, 'base64') }
}

async function choose(page: Page, button: string, names: string[]): Promise<void> {
  const files = []
  for (const n of names) files.push(await photo(page, n))
  const picker = page.waitForEvent('filechooser')
  await tap(page, button)
  await (await picker).setFiles(files)
}

async function newMinutes(page: Page): Promise<string> {
  await page.goto('./meeting-records/draft/new')
  const title = `E2E ${Date.now()}`
  await page.getByRole('textbox').first().fill(title)
  await tap(page, 'Continue')
  await expect(page.getByText('Take photo', { exact: true })).toBeVisible()
  await expect(page).toHaveURL(/draft\/\d+/)
  return new URL(page.url()).pathname.match(/draft\/(\d+)/)![1]
}

async function discard(page: Page, id: string): Promise<void> {
  await page.goto(`./meeting-records/draft/${id}`)
  await tap(page, 'Publish')
  await tap(page, 'Discard draft')
  const gone = page.waitForResponse((r) => r.request().method() === 'DELETE' && r.url().endsWith(`/${id}/draft`))
  await tap(page, 'Discard')
  expect((await gone).status()).toBe(200)
}

const stored = (page: Page): Promise<string[]> => page.evaluate(() => new Promise<string[]>((resolve) => {
  const req = indexedDB.open('esamithi-drafts')
  req.onsuccess = () => {
    const db = req.result
    if (!db.objectStoreNames.contains('kv')) { db.close(); return resolve([]) }
    const all = db.transaction('kv').objectStore('kv').getAllKeys()
    all.onsuccess = () => { db.close(); resolve(all.result as string[]) }
  }
}))

test.describe('the Secretary', () => {
  test.skip(!CODE || !NIC || !PIN, 'set E2E_SECRETARY_CODE, E2E_SECRETARY_NIC and E2E_SECRETARY_PIN')
  // WebKit can't intercept requests of a page with a service worker
  test.use({ serviceWorkers: 'block' })
  test.beforeEach(async ({ page }, info) => signInOnce(page, info.project.name, CODE, NIC, PIN))

  test('pages: photos, order and PDF; a failed page survives closing the site', async ({ page, context }) => {
    const id = await newMinutes(page)
    await choose(page, 'From gallery', ['Page A', 'Page B'])
    await expect(page.getByText('2 pages', { exact: true }).first()).toBeVisible()

    // The camera asks for the next page
    await choose(page, 'Take photo', ['Page C'])
    await expect(page.getByText('3 pages', { exact: true }).first()).toBeVisible()
    await tap(page, 'Done')

    // No connection: the page waits, and is kept on the phone
    await page.route('**/draft/pages', (r) => r.abort())
    await choose(page, 'From gallery', ['Page D'])
    await expect(page.getByText('Tap to retry', { exact: true })).toBeVisible()
    await expect.poll(async () => (await stored(page)).filter((k) => k.startsWith('page|')).length).toBe(1)
    const again = await context.newPage()
    await page.close()
    await again.goto(`./meeting-records/draft/${id}`)
    await expect(again.getByText('4 pages', { exact: true }).first()).toBeVisible()
    await expect.poll(async () => (await stored(again)).filter((k) => k.startsWith('page|')).length).toBe(0)

    const pdf = again.waitForResponse((r) => r.url().endsWith('/draft/pdf'))
    await tap(again, 'Preview PDF')
    expect((await (await pdf).json()).page_count).toBe(4)
    await discard(again, id)
  })

  test('agenda: the Secretary starts one from the hub', async ({ page }) => {
    await page.goto('./meeting-records/secretary')
    await tap(page, 'Add Agenda')
    await page.getByRole('textbox').first().fill(`E2E agenda ${Date.now()}`)
    await tap(page, 'Continue')
    await expect(page).toHaveURL(/draft\/\d+/)
    await expect(page.getByText('Reading', { exact: true })).toHaveCount(0)
    await discard(page, new URL(page.url()).pathname.match(/draft\/(\d+)/)![1])
  })

  test('recording: pause, stop, listen, upload', async ({ page }, info) => {
    test.skip(info.project.name !== 'chrome-android', 'needs a fake microphone')
    const id = await newMinutes(page)
    await choose(page, 'From gallery', ['Page A'])
    await expect(page.getByText('1 pages', { exact: true }).or(page.getByText('1 page', { exact: true })).first()).toBeVisible()
    await tap(page, 'Reading')
    await tap(page, 'Start recording')
    await expect(page.getByText(/^0:0[3-9]$/)).toBeVisible()
    await tap(page, 'Pause')
    await expect(page.getByText('Paused', { exact: true })).toBeVisible()
    await tap(page, 'Resume')
    await page.waitForTimeout(3000)
    await tap(page, 'Stop')
    await expect(page.getByText('Your recording', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Play' }).click()
    await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible()
    const done = page.waitForResponse((r) => r.url().endsWith('/complete'))
    await tap(page, 'Use this recording')
    const draft = await (await done).json()
    expect(draft.audio_ms).toBeGreaterThan(4000)
    expect(draft.audio_ms).toBeLessThan(20000)
    await expect.poll(async () => (await stored(page)).filter((k) => !k.startsWith('page|'))).toEqual([])

    // What members will hear can jump to any time
    const seek = await page.evaluate(async (url) => {
      const a = new Audio(url)
      await new Promise((r, j) => { a.onloadedmetadata = r; a.onerror = () => j(new Error('cannot play')); a.load() })
      a.currentTime = 3
      await new Promise((r) => { a.onseeked = r })
      return { duration: a.duration, at: a.currentTime }
    }, draft.audio_url)
    expect(seek.duration).toBeGreaterThan(4)
    expect(seek.at).toBeCloseTo(3, 0)
    await discard(page, id)
  })

  test('recording: cut off by a reload, the part so far is offered back', async ({ page }, info) => {
    test.skip(info.project.name !== 'chrome-android', 'needs a fake microphone')
    const id = await newMinutes(page)
    await tap(page, 'Reading')
    await tap(page, 'Start recording')
    await expect.poll(async () => (await stored(page)).filter((k) => k.startsWith('chunk|')).length, { timeout: 30_000 }).toBeGreaterThan(0)
    await page.waitForTimeout(500)
    await page.reload()
    await tap(page, 'Reading')
    await expect(page.getByText('Your recording', { exact: true })).toBeVisible()
    const done = page.waitForResponse((r) => r.url().endsWith('/complete'))
    await tap(page, 'Use this recording')
    expect((await (await done).json()).audio_ms).toBeGreaterThan(8000)
    await discard(page, id)
  })

  test('recording: the microphone is taken away (a call), the part so far is kept', async ({ page }, info) => {
    test.skip(info.project.name !== 'chrome-android', 'needs a fake microphone')
    await page.addInitScript(() => {
      const md = navigator.mediaDevices
      const get = md.getUserMedia.bind(md)
      md.getUserMedia = async (c) => {
        const s = await get(c)
        ;(window as unknown as { mic: MediaStreamTrack }).mic = s.getAudioTracks()[0]
        return s
      }
    })
    await page.reload()
    const id = await newMinutes(page)
    await tap(page, 'Reading')
    await tap(page, 'Start recording')
    await expect(page.getByText(/^0:0[4-9]$/)).toBeVisible()
    await page.evaluate(() => {
      const t = (window as unknown as { mic: MediaStreamTrack }).mic
      t.stop()
      t.dispatchEvent(new Event('ended'))
    })
    await expect(page.getByText(/^Recording stopped at 0:0\d/)).toBeVisible()

    // The connection drops: Retry carries on from where it stopped
    await page.route('**/complete', (r) => r.abort(), { times: 1 })
    await tap(page, 'Use this recording')
    await tap(page, 'Continue the upload')
    await expect(page.getByText(/^Recording attached/)).toBeVisible()
    await discard(page, id)
  })

  test('publish', async ({ page }) => {
    test.skip(!process.env.E2E_SECRETARY_PUBLISH, 'publishing notifies members')
    await newMinutes(page)
    await choose(page, 'From gallery', ['Page A'])
    await expect(page.getByText(/^1 pages?$/).first()).toBeVisible()
    await tap(page, 'Publish')
    await page.getByRole('button', { name: /Publish$/ }).click()
    await page.getByRole('button', { name: /Publish$/ }).last().click()
    await expect(page.getByText(/^Meeting minutes published \(v\d+\)$/)).toBeVisible()
    await page.waitForTimeout(2000) // and it stays
    await expect(page.getByText(/already been published/)).toHaveCount(0)
  })

  // Last: it ends the shared session
  test('signing out warns about work not uploaded, then removes it', async ({ page }) => {
    const id = await newMinutes(page)
    await page.route('**/draft/pages', (r) => r.abort())
    await choose(page, 'From gallery', ['Page A'])
    await expect(page.getByText('Tap to retry', { exact: true })).toBeVisible()
    await expect.poll(async () => (await stored(page)).length).toBe(1)
    await page.goto('./me')
    await tap(page, 'Sign out')
    await expect(page.getByText(/not uploaded yet/)).toBeVisible()
    await tap(page, 'Sign out')
    await expect(page.getByText('I already have a PIN', { exact: true })).toBeVisible()
    expect(await stored(page)).toEqual([])
    await signIn(page, CODE, NIC, PIN)
    await discard(page, id)
  })
})
