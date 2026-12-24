import { expect, test, type Browser, type Page, type TestInfo } from '@playwright/test'
import { signIn, tap } from './helpers'

// Officer tools on the website (docs/OFFICER-ROLES-REQUIREMENTS.md §6.11):
// Puruka moderation. Needs an officer whose role carries puruka.moderate, and
// an ordinary member who reports a post:
//   E2E_OFFICER_CODE=… E2E_OFFICER_NIC=… E2E_OFFICER_PIN=…
//   E2E_MEMBER_CODE=… E2E_MEMBER_NIC=… E2E_MEMBER_PIN=…
// It leaves one report on one post (reporting twice counts once) and two lines
// in the officer's own activity; the post itself ends Active again.
const O = { code: process.env.E2E_OFFICER_CODE || '', nic: process.env.E2E_OFFICER_NIC || '', pin: process.env.E2E_OFFICER_PIN || '' }
const M = { code: process.env.E2E_MEMBER_CODE || '', nic: process.env.E2E_MEMBER_NIC || '', pin: process.env.E2E_MEMBER_PIN || '' }

// A second visitor on the same kind of phone
async function freshPage(browser: Browser, info: TestInfo): Promise<Page> {
  const u = info.project.use
  const context = await browser.newContext({
    baseURL: u.baseURL, viewport: u.viewport, userAgent: u.userAgent, deviceScaleFactor: u.deviceScaleFactor,
    isMobile: u.isMobile, hasTouch: u.hasTouch, locale: u.locale
  })
  return context.newPage()
}

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).last()

test.describe('officer: Puruka moderation', () => {
  test.skip(!O.code || !O.nic || !O.pin || !M.code || !M.nic || !M.pin, 'set E2E_OFFICER_* and E2E_MEMBER_*')

  test('a reported post is taken down and brought back', async ({ browser }, info) => {
    // A member reports the first post that is not their own
    const member = await freshPage(browser, info)
    await signIn(member, M.code, M.nic, M.pin)
    const feed = member.waitForResponse((r) => r.request().method() === 'GET' && /\/puruka(\?|$)/.test(r.url()) && r.ok())
    await tap(member, 'Puruka')
    const items = (await (await feed).json()).items as Array<{ id: number; title: string; is_owner?: boolean }>
    const post = items.find((x) => !x.is_owner)
    test.skip(!post, 'no post by another member to report')
    await member.goto(`./puruka/${post!.id}`)
    await tap(member, 'Report this post')
    const reported = member.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith(`/puruka/${post!.id}/report`))
    await button(member, 'Not genuine').click()
    expect((await reported).ok()).toBeTruthy()
    await member.context().close()

    // The officer opens the Puruka tool from the hub
    const officer = await freshPage(browser, info)
    await signIn(officer, O.code, O.nic, O.pin)
    await tap(officer, 'Your officer tools')
    await expect(officer.getByText('Your tools', { exact: true })).toBeVisible()
    await tap(officer, 'Puruka')
    await expect(officer.getByText('Posts members reported. Reporters are not named here.', { exact: true })).toBeVisible()
    const row = officer.getByText(post!.title, { exact: true }).last()
    await expect(row).toBeVisible()
    await expect(officer.getByText(/report.* · .*Not genuine/).last()).toBeVisible()

    // Take it down: it leaves Reported and shows under Taken down
    await row.click()
    await button(officer, 'Take down').click()
    const removed = officer.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith(`/me/officer/puruka/${post!.id}/remove`))
    await button(officer, 'Take down').click()
    expect((await removed).ok()).toBeTruthy()
    await expect(officer.getByText(post!.title, { exact: true })).toHaveCount(0)
    await tap(officer, 'Taken down')
    await expect(officer.getByText(post!.title, { exact: true }).last()).toBeVisible()

    // Bring it back: Reported again, and members can open it
    await officer.getByText(post!.title, { exact: true }).last().click()
    const restored = officer.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith(`/me/officer/puruka/${post!.id}/restore`))
    await button(officer, 'Bring back').click()
    expect((await restored).ok()).toBeTruthy()
    await expect(officer.getByText(post!.title, { exact: true })).toHaveCount(0)
    await tap(officer, 'Reported')
    await expect(officer.getByText(post!.title, { exact: true }).last()).toBeVisible()

    // Both changes are in My activity
    await officer.goBack()
    await tap(officer, 'My activity')
    await expect(officer.getByText(`Brought back Puruka post "${post!.title}"`, { exact: true }).first()).toBeVisible()
    await expect(officer.getByText(`Took down Puruka post "${post!.title}"`, { exact: true }).first()).toBeVisible()
    await officer.context().close()
  })
})
