import { api, reportTarget } from '../api/client'
import * as SecureStore from './storage'

// Notifications on the iPhone website (docs/MEMBER-PWA-REQUIREMENTS.md §5.2).
// iOS allows web push only in the Home Screen app (iOS 16.4+), and only after
// the member taps a button: permission is never asked on its own (WEB-PUSH-6).
// The browser has one push subscription; each society the member turns
// notifications on for registers it on its own server (WEB-PUSH-8).

export type WebPushState = 'unsupported' | 'install-first' | 'off' | 'on' | 'blocked'

const flagKey = (slug: string): string => `esamithi.${slug}.webPush`

// No expo-notifications on the web: tab-layout routing uses onPushOpen instead
export function getNotifications(): null {
  return null
}

function supported(): boolean {
  return typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
}

function ios(): boolean {
  if (typeof navigator === 'undefined') return false
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)
}

function standalone(): boolean {
  return (navigator as Navigator & { standalone?: boolean }).standalone === true ||
    window.matchMedia?.('(display-mode: standalone)').matches === true
}

async function registration(): Promise<ServiceWorkerRegistration | null> {
  try {
    return (await navigator.serviceWorker.getRegistration()) ?? null
  } catch {
    return null
  }
}

function keyBytes(base64url: string): Uint8Array {
  const pad = '='.repeat((4 - (base64url.length % 4)) % 4)
  const raw = atob((base64url + pad).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(raw, (c) => c.charCodeAt(0))
}

export async function webPushState(): Promise<WebPushState> {
  if (!supported()) return ios() && !standalone() ? 'install-first' : 'unsupported'
  if (ios() && !standalone()) return 'install-first'
  if (Notification.permission === 'denied') return 'blocked'
  const slug = reportTarget().slug
  if (Notification.permission !== 'granted' || !slug) return 'off'
  const reg = await registration()
  const sub = await reg?.pushManager.getSubscription()
  return sub && (await SecureStore.getItemAsync(flagKey(slug))) === '1' ? 'on' : 'off'
}

// Call straight from a tap: Safari only shows the permission question then
export async function enableWebPush(): Promise<WebPushState> {
  if (!supported()) return 'unsupported'
  const permission = await Notification.requestPermission()
  if (permission === 'denied') return 'blocked'
  if (permission !== 'granted') return 'off'
  const slug = reportTarget().slug
  const reg = await registration()
  if (!reg || !slug) return 'off'
  const { data } = await api.get<{ key: string }>('/me/web-push/key')
  const sub =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(data.key) as BufferSource }))
  await api.post('/me/web-push', { subscription: sub.toJSON() })
  await SecureStore.setItemAsync(flagKey(slug), '1')
  return 'on'
}

// Off for this society only: the browser keeps its subscription for the others
export async function disableWebPush(): Promise<void> {
  const slug = reportTarget().slug
  const sub = await (await registration())?.pushManager.getSubscription()
  if (sub) await api.delete('/me/web-push', { data: { endpoint: sub.endpoint } }).catch(() => {})
  if (slug) await SecureStore.deleteItemAsync(flagKey(slug))
}

// Signing out (WEB-AUTH-6): this society stops notifying this browser. Runs
// while the session is still valid, before the logout call.
export async function forgetPushForSignOut(): Promise<void> {
  if (!supported()) return
  try {
    await disableWebPush()
  } catch {
    // best effort; the server also drops dead subscriptions on its own
  }
}

// The signed-in shell mounted or the society switched: if notifications are
// on for this society, re-register (the endpoint can change). Never asks.
export async function registerPushToken(): Promise<void> {
  try {
    if (!supported() || Notification.permission !== 'granted') return
    const slug = reportTarget().slug
    if (!slug || (await SecureStore.getItemAsync(flagKey(slug))) !== '1') return
    const sub = await (await registration())?.pushManager.getSubscription()
    if (sub) await api.post('/me/web-push', { subscription: sub.toJSON() })
  } catch {
    // offline: next time
  }
}

export type PushData = { type?: string; id?: number | string; report_id?: number | string; sam?: string }

// A tapped notification (WEB-PUSH-7). The service worker either messages the
// open app or opens it with ?push=<data>; both arrive here once.
export function onPushOpen(handler: (data: PushData) => void): () => void {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return () => {}
  const onMessage = (e: MessageEvent): void => {
    if (e.data && e.data.type === 'esamithi-push-open') handler((e.data.data ?? {}) as PushData)
  }
  navigator.serviceWorker.addEventListener('message', onMessage)
  try {
    const url = new URL(window.location.href)
    const raw = url.searchParams.get('push')
    if (raw) {
      url.searchParams.delete('push')
      window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash)
      handler(JSON.parse(raw) as PushData)
    }
  } catch {
    // a malformed link: open the app normally
  }
  return () => navigator.serviceWorker.removeEventListener('message', onMessage)
}
