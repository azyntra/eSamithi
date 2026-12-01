// The iPhone website's storage (docs/MEMBER-PWA-REQUIREMENTS.md §2.3, §9).
// Browser localStorage for non-secret values only: saved societies, the active
// society, language, theme, notices seen, remembered tabs, unsent text. The
// sign-in itself is an HttpOnly cookie the page can't read, so for a
// `*.refreshToken` key only a "signed in here" marker is ever written — a real
// token never reaches localStorage, whatever a caller passes.
export const WEB_SESSION_MARKER = 'cookie'

const isSessionKey = (key: string): boolean => key.endsWith('.refreshToken')

function store(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null
  } catch {
    return null // private mode or storage blocked
  }
}

export async function getItemAsync(key: string): Promise<string | null> {
  try {
    return store()?.getItem(key) ?? null
  } catch {
    return null
  }
}

export async function setItemAsync(key: string, value: string): Promise<void> {
  try {
    store()?.setItem(key, isSessionKey(key) ? WEB_SESSION_MARKER : value)
  } catch {
    // full or blocked: the app keeps working, it just won't remember this
  }
}

export async function deleteItemAsync(key: string): Promise<void> {
  try {
    store()?.removeItem(key)
  } catch {
    // nothing stored
  }
}
