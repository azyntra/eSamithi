import axios from 'axios'
import Constants from 'expo-constants'
import { Platform } from 'react-native'
import * as SecureStore from './storage'

// Multi-samithi profiles (plan §2.6): a member can enroll in several
// samithis. Each profile is a resolved { code, slug, name, apiUrl }; refresh
// tokens are stored per samithi so switching is silent while sessions last.
export interface SamithiProfile {
  code: string
  slug: string
  name: string
  apiUrl: string
}

const extra = (Constants.expoConfig?.extra ?? {}) as { directoryUrl?: string }
const IS_WEB = Platform.OS === 'web'
// The iPhone website asks its own server's directory (same-origin, §2.2)
export const DIRECTORY_URL: string = IS_WEB
  ? `${globalThis.location?.origin ?? ''}/directory`
  : extra.directoryUrl ?? 'http://212.227.103.150/directory'

// The API the website fronts, set at build time (deploy/*member-web*). A
// society on another server can't be served from this site (§3.6). Unset in
// local development: every society is allowed.
const WEB_SERVES: string | undefined = process.env.EXPO_PUBLIC_MEMBER_API

// The society code in the QR poster's link (m.esamithi.com/?code=SAM-4217,
// WEB-INST-3), read once when the website opens; it pre-fills the code screen
export const LINK_CODE: string | null = (() => {
  if (!IS_WEB) return null
  try {
    return new URLSearchParams(globalThis.location?.search ?? '').get('code')
  } catch {
    return null
  }
})()

const PROFILES_KEY = 'esamithi.profiles'
const ACTIVE_KEY = 'esamithi.activeSlug'

export function refreshTokenKey(slug: string): string {
  return `esamithi.${slug}.refreshToken`
}

export async function loadProfiles(): Promise<SamithiProfile[]> {
  try {
    const raw = await SecureStore.getItemAsync(PROFILES_KEY)
    return raw ? (JSON.parse(raw) as SamithiProfile[]) : []
  } catch {
    return []
  }
}

async function saveProfiles(list: SamithiProfile[]): Promise<void> {
  await SecureStore.setItemAsync(PROFILES_KEY, JSON.stringify(list))
}

export async function upsertProfile(profile: SamithiProfile): Promise<SamithiProfile[]> {
  const list = await loadProfiles()
  const next = [...list.filter((p) => p.slug !== profile.slug), profile]
  await saveProfiles(next)
  return next
}

export async function getActiveSlug(): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(ACTIVE_KEY)
  } catch {
    return null
  }
}

export async function setActiveSlugStored(slug: string | null): Promise<void> {
  if (slug) await SecureStore.setItemAsync(ACTIVE_KEY, slug)
  else await SecureStore.deleteItemAsync(ACTIVE_KEY).catch(() => {})
}

// Resolve a samithi join code via the directory service. Errors carry a
// `kind` the screens map to translated messages.
export type ResolveErrorKind = 'unknown' | 'inactive' | 'network' | 'otherServer'

export async function resolveSamithiCode(code: string): Promise<SamithiProfile> {
  const clean = String(code || '').trim().toUpperCase()
  try {
    const res = await axios.get(`${DIRECTORY_URL}/v1/resolve/${encodeURIComponent(clean)}`, { timeout: 10000 })
    const record = res.data as { slug: string; name: string; api_url: string; status: string }
    if (record.status !== 'active') {
      throw Object.assign(new Error('samithi inactive'), { kind: 'inactive' as ResolveErrorKind })
    }
    if (IS_WEB && WEB_SERVES && record.api_url.replace(/\/+$/, '') !== WEB_SERVES.replace(/\/+$/, '')) {
      throw Object.assign(new Error('another server'), { kind: 'otherServer' as ResolveErrorKind })
    }
    return { code: clean, slug: record.slug, name: record.name, apiUrl: record.api_url }
  } catch (err) {
    if ((err as { kind?: string }).kind) throw err
    if (axios.isAxiosError(err) && err.response?.status === 404) {
      throw Object.assign(new Error('unknown code'), { kind: 'unknown' as ResolveErrorKind })
    }
    throw Object.assign(new Error('directory unreachable'), { kind: 'network' as ResolveErrorKind })
  }
}
