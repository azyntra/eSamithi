// IndexedDB for the iPhone website (docs/MEMBER-PWA-REQUIREMENTS.md §6): pages
// waiting to upload and the recording in progress, kept on the phone until the
// server has them. Imported only by *.web files, so Android never bundles it.
// Bytes are stored as ArrayBuffers: Safari has lost Blobs kept in IndexedDB.
const DB = 'esamithi-drafts'
const STORE = 'kv'

let opening: Promise<IDBDatabase> | null = null

function open(): Promise<IDBDatabase> {
  opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE)
    req.onsuccess = () => {
      // Safari closes the database of a page left in the background
      req.result.onclose = () => { opening = null }
      resolve(req.result)
    }
    req.onerror = () => reject(req.error)
  }).catch((err: unknown) => { opening = null; throw err })
  return opening
}

async function run<T>(mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await open()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode)
    const req = work(tx.objectStore(STORE))
    tx.oncomplete = () => resolve(req ? req.result : undefined)
    tx.onerror = () => reject(tx.error)
    tx.onabort = () => reject(tx.error)
  })
}

const under = (prefix: string): IDBKeyRange => IDBKeyRange.bound(prefix, `${prefix}￿`)

export const put = (key: string, value: unknown): Promise<unknown> => run('readwrite', (s) => s.put(value, key))
export const get = async <T>(key: string): Promise<T | undefined> => (await run('readonly', (s) => s.get(key))) as T | undefined
export const keys = async (prefix: string): Promise<string[]> => ((await run('readonly', (s) => s.getAllKeys(under(prefix)))) ?? []) as string[]
export const all = async <T>(prefix: string): Promise<T[]> => ((await run('readonly', (s) => s.getAll(under(prefix)))) ?? []) as T[]
export const remove = (key: string): Promise<unknown> => run('readwrite', (s) => s.delete(key))
export const removeUnder = (prefix: string): Promise<unknown> => run('readwrite', (s) => s.delete(under(prefix)))

// One key scheme, always starting with what and whose: society, then draft
export const pagePrefix = (slug: string | undefined, reportId?: number): string => `page|${slug ?? 'default'}|${reportId === undefined ? '' : `${reportId}|`}`
export const recKey = (slug: string | undefined, reportId: number): string => `rec|${slug ?? 'default'}|${reportId}|`
export const recPrefix = (slug: string | undefined): string => `rec|${slug ?? 'default'}|`
export const chunkPrefix = (slug: string | undefined, reportId?: number, recId?: string): string =>
  `chunk|${slug ?? 'default'}|${reportId === undefined ? '' : `${reportId}|`}${recId === undefined ? '' : `${recId}|`}`
