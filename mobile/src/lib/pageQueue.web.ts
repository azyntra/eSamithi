import * as store from './webStore'

// WEB-SEC-1: a page waiting to upload is kept as its picture, so a closed tab
// or a restarted phone carries on where it stopped.
export interface QueuedPage { uri: string; clientRef: string; replacePageId?: number }
interface Saved { clientRef: string; replacePageId?: number; order: number; data: ArrayBuffer }

// One change at a time, so a page removed straight after it was added can't
// come back
let chain: Promise<void> = Promise.resolve()

export async function loadPageQueue(slug: string | undefined, reportId: number): Promise<QueuedPage[]> {
  await chain
  const saved = await store.all<Saved>(store.pagePrefix(slug, reportId))
  return saved
    .sort((a, b) => a.order - b.order)
    .map((s) => ({ uri: URL.createObjectURL(new Blob([s.data], { type: 'image/jpeg' })), clientRef: s.clientRef, replacePageId: s.replacePageId }))
}

export function savePageQueue(slug: string | undefined, reportId: number, pages: QueuedPage[]): Promise<void> {
  const prefix = store.pagePrefix(slug, reportId)
  const work = chain.then(async () => {
    const stored = new Set(await store.keys(prefix))
    for (const [i, page] of pages.entries()) {
      const key = prefix + page.clientRef
      if (stored.delete(key)) continue
      const data = await (await fetch(page.uri)).arrayBuffer()
      await store.put(key, { clientRef: page.clientRef, replacePageId: page.replacePageId, order: Date.now() + i, data } satisfies Saved)
    }
    for (const gone of stored) await store.remove(gone)
  })
  chain = work.catch(() => {})
  return work
}
