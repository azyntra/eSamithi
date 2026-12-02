import * as store from './webStore'

// Pages and recordings not yet on the server, for one society
export async function countUnsent(slug: string | undefined): Promise<number> {
  try {
    return (await store.keys(store.pagePrefix(slug))).length + (await store.keys(store.recPrefix(slug))).length
  } catch {
    return 0
  }
}

// Signing out, or discarding one draft
export async function clearUnsent(slug: string | undefined, reportId?: number): Promise<void> {
  try {
    await store.removeUnder(store.pagePrefix(slug, reportId))
    await store.removeUnder(reportId === undefined ? store.recPrefix(slug) : store.recKey(slug, reportId))
    await store.removeUnder(store.chunkPrefix(slug, reportId))
  } catch {
    // storage blocked: nothing was kept
  }
}
