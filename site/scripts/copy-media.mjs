// Copies the two finished films (and their posters) into public/media so the
// build serves them at /media/{office|member}-{16x9|9x16}.{mp4,jpg} (§5.1 H5).
// public/media is git-ignored: the films live in docs/promo-video/*/final.
import { copyFileSync, existsSync, mkdirSync, statSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '../..')
const out = resolve(import.meta.dirname, '../public/media')
mkdirSync(out, { recursive: true })
// Exact file names (the film folders get tidied by hand, so no name patterns).
const A = 'docs/promo-video/app-video/final/', W = 'docs/promo-video/web-video/final/'
const files = [
  [W + 'eSamithi-office-web-app-16x9.mp4', 'office-16x9.mp4'], [W + 'poster-16x9.jpg', 'office-16x9.jpg'],
  [W + 'eSamithi-office-web-app-9x16.mp4', 'office-9x16.mp4'], [W + 'poster-9x16.jpg', 'office-9x16.jpg'],
  [A + 'new-eSamithi-iPhone-app-02-16x9.mp4', 'member-16x9.mp4'], [A + 'poster-16x9.jpg', 'member-16x9.jpg'],
  [A + 'eSamithi-iPhone-app-02-9x16.mp4', 'member-9x16.mp4'], [A + 'poster-9x16.jpg', 'member-9x16.jpg']
]
let missing = 0
for (const [from, to] of files) {
  const src = resolve(root, from)
  if (!existsSync(src)) { console.error(`missing: ${from}`); missing++; continue }
  copyFileSync(src, resolve(out, to))
  console.log(`${to}  ${(statSync(src).size / 1048576).toFixed(1)} MB`)
}
process.exit(missing ? 1 : 0)
