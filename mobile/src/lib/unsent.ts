// Work kept only on this device, checked before signing out (WEB-AUTH-6). On
// Android drafts stay on the phone as before, so there is nothing to warn about.
export async function countUnsent(_slug: string | undefined): Promise<number> { // eslint-disable-line @typescript-eslint/no-unused-vars
  return 0
}
export async function clearUnsent(_slug: string | undefined, _reportId?: number): Promise<void> {} // eslint-disable-line @typescript-eslint/no-unused-vars
