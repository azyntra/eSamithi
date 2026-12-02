import { expect, type Page } from '@playwright/test'

export const tap = async (page: Page, text: string): Promise<void> => {
  await page.getByText(text, { exact: true }).last().click()
}

export async function signIn(page: Page, code: string, nic: string, pin: string): Promise<void> {
  await page.goto('./')
  // A first visit in mobile Safari shows the install steps once
  const ok = page.getByText('හරි', { exact: true }).or(page.getByText('OK', { exact: true }))
  await page.getByText('EN', { exact: true }).or(page.getByText('I already have a PIN', { exact: true })).first().waitFor()
  if (await ok.count()) await ok.last().click()
  if (await page.getByText('Get Started', { exact: true }).or(page.getByText('පටන් ගන්න', { exact: true })).count()) {
    await tap(page, 'EN')
    await tap(page, 'Get Started')
    await page.getByRole('textbox').first().fill(code)
    await tap(page, 'Find samithi')
    await tap(page, 'Continue')
  }
  await tap(page, 'I already have a PIN')
  // This phone may remember the NIC from last time
  await page.getByText('NIC number', { exact: true }).waitFor()
  if (await page.getByRole('textbox').count()) await page.getByRole('textbox').first().fill(nic)
  for (const d of pin) await tap(page, d)
  await tap(page, 'Log in')
  await expect(page.getByText(/^Hello,/)).toBeVisible()
}

// Signing in is limited per address, so a suite signs in once per project and
// starts each test from that session.
const sessions = new Map<string, Awaited<ReturnType<ReturnType<Page['context']>['storageState']>>>()

export async function signInOnce(page: Page, project: string, code: string, nic: string, pin: string): Promise<void> {
  const key = `${project}|${code}|${nic}`
  const saved = sessions.get(key)
  if (!saved) {
    await signIn(page, code, nic, pin)
    sessions.set(key, await page.context().storageState())
    return
  }
  await page.context().addCookies(saved.cookies)
  const local = saved.origins.flatMap((o) => o.localStorage)
  await page.addInitScript((items) => {
    if (sessionStorage.getItem('e2e')) return
    sessionStorage.setItem('e2e', '1')
    for (const i of items) localStorage.setItem(i.name, i.value)
  }, local)
  await page.goto('./')
  await expect(page.getByText(/^Hello,/)).toBeVisible()
}
