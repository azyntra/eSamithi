// Desktop releases for /download/ (§5.9). Read from the electron-updater feed
// at build time, so the page always matches what the apps update to; the
// committed src/data/releases.json is used when the feed can't be reached.
import fallback from '../data/releases.json'

export interface Release { version: string; file: string; size: number; sha512: string; date: string }
export const FEED = process.env.RELEASES_FEED || 'https://api.esamithi.com/updates/'

// The feed is tiny, flat YAML written by electron-builder: read it with regexes.
export function parseFeed(yml: string, prefer: RegExp): Release | null {
  const version = /^version:\s*(.+)$/m.exec(yml)?.[1]?.trim()
  const date = /^releaseDate:\s*'?([0-9-]{10})/m.exec(yml)?.[1]
  const files = [...yml.matchAll(/- url:\s*(.+)\n\s+sha512:\s*(\S+)\n\s+size:\s*(\d+)/g)].map((m) => ({ file: m[1].trim(), sha512: m[2], size: Number(m[3]) }))
  const f = files.find((x) => prefer.test(x.file)) || files[0]
  if (!version || !f) return null
  return { version, date: date || '', ...f }
}

async function get(name: string, prefer: RegExp): Promise<Release | null> {
  try {
    const r = await fetch(FEED + name, { signal: AbortSignal.timeout(8000) })
    return r.ok ? parseFeed(await r.text(), prefer) : null
  } catch { return null }
}

let cached: Promise<{ windows: Release; mac: Release; live: boolean }> | undefined
export function releases() {
  cached ??= (async () => {
    const [w, m] = await Promise.all([get('latest.yml', /\.exe$/), get('latest-mac.yml', /\.dmg$/)])
    return { windows: w || fallback.windows, mac: m || fallback.mac, live: !!(w && m) }
  })()
  return cached
}

// Files are served by the site's nginx from the same folder the feed lives in.
export const fileUrl = (file: string) => '/downloads/' + encodeURIComponent(file)
