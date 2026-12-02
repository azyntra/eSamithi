import * as SecureStore from './storage'

// Pages waiting to upload survive the app closing: kept per society and draft.
// The phone keeps the resized files' addresses; the website (pageQueue.web.ts)
// must keep the pictures themselves.
export interface QueuedPage { uri: string; clientRef: string; replacePageId?: number }

const key = (slug: string | undefined, reportId: number): string => `esamithi.mm.queue.${slug ?? 'default'}.${reportId}`

export async function loadPageQueue(slug: string | undefined, reportId: number): Promise<QueuedPage[]> {
  const raw = await SecureStore.getItemAsync(key(slug, reportId))
  return raw ? (JSON.parse(raw) as QueuedPage[]) : []
}

export async function savePageQueue(slug: string | undefined, reportId: number, pages: QueuedPage[]): Promise<void> {
  await (pages.length ? SecureStore.setItemAsync(key(slug, reportId), JSON.stringify(pages)) : SecureStore.deleteItemAsync(key(slug, reportId)))
}
