#!/usr/bin/env node
// Builds the member website for iPhone (docs/MEMBER-PWA-REQUIREMENTS.md §2).
//
//   node scripts/build-member-web.mjs testbed   → web-build/testbed  (console.esamithi.com/iphone/)
//   node scripts/build-member-web.mjs prod      → web-build/prod     (m.esamithi.com)
//
// The website needs a few settings the Android app must not get: a single-page
// export, the /iphone base path on the testbed, and per-screen code splitting.
// app.json feeds the Android runtime fingerprint, so changing it would cut
// every installed phone off from over-the-air updates. The export therefore
// runs from a temporary copy with those settings; the real app.json is never
// touched. After the export this adds the parts that make it an iPhone app:
// web manifest, icons, iOS meta tags and the service worker.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ENVS = {
  // `api` is the directory's api_url for the societies this site serves (§3.6)
  // Not "/m": expo-router strips the base from the start of every path it
  // parses, so /meeting-records became "eeting-records" (and /me, /money…).
  // No screen's address may start with the testbed base.
  testbed: { base: '/iphone', api: 'http://212.227.103.150/api/v1' },
  prod: { base: '', api: 'https://api.esamithi.com/api/v1' }
}
const THEME = '#1E64D4'
const BACKGROUND = '#F4F7FC'

const env = process.argv[2]
if (!ENVS[env]) {
  console.error(`usage: node scripts/build-member-web.mjs <${Object.keys(ENVS).join('|')}>`)
  process.exit(1)
}
const { base, api } = ENVS[env]
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const out = path.join(root, 'web-build', env)
const sha = (() => {
  try { return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: root }).toString().trim() } catch { return 'nogit' }
})()
const build = `${sha}-${new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12)}`

// ── 1. A temporary copy with the web-only settings ────────────────────────────
// Inside the project (gitignored) so packages resolve from ../node_modules and
// exported asset paths stay relative, never naming folders on this computer
const tmp = path.join(root, '.web-tmp')
fs.rmSync(tmp, { recursive: true, force: true })
fs.mkdirSync(tmp)
for (const f of ['app.json', 'package.json', 'tsconfig.json', 'expo-env.d.ts']) {
  if (fs.existsSync(path.join(root, f))) fs.copyFileSync(path.join(root, f), path.join(tmp, f))
}
for (const d of ['src', 'assets', 'plugins']) fs.cpSync(path.join(root, d), path.join(tmp, d), { recursive: true })

const appJson = JSON.parse(fs.readFileSync(path.join(tmp, 'app.json'), 'utf8'))
const expo = appJson.expo
expo.web = { ...expo.web, output: 'single', name: 'eSamithi', shortName: 'eSamithi', themeColor: THEME, backgroundColor: BACKGROUND, lang: 'si' }
expo.experiments = { ...expo.experiments, ...(base ? { baseUrl: base } : {}) }
// Load each screen's code when it is first opened, not all up front (§2.4)
expo.plugins = expo.plugins.map((pl) =>
  pl === 'expo-router' ? ['expo-router', { asyncRoutes: { web: true, default: 'development' } }] : pl
)
fs.writeFileSync(path.join(tmp, 'app.json'), JSON.stringify(appJson, null, 2))

// ── 2. Export ─────────────────────────────────────────────────────────────────
fs.rmSync(out, { recursive: true, force: true })
console.log(`── exporting ${env} (build ${build})`)
execFileSync('npx', ['expo', 'export', '--platform', 'web', '--output-dir', out, '--clear'], {
  cwd: tmp,
  stdio: 'inherit',
  env: {
    ...process.env,
    CI: '1',
    EXPO_PUBLIC_MEMBER_API: api,
    EXPO_PUBLIC_WEB_BASE: base,
    EXPO_PUBLIC_WEB_BUILD: build
  }
})
fs.rmSync(tmp, { recursive: true, force: true })

// ── 3. Icons (iPhone rounds the corners itself; the icon is full-bleed) ───────
const icon = path.join(root, 'assets', 'images', 'icon.png')
fs.mkdirSync(path.join(out, 'icons'), { recursive: true })
for (const [name, size] of [['icon-192.png', 192], ['icon-512.png', 512], ['apple-touch-icon.png', 180]]) {
  execFileSync('sips', ['-z', String(size), String(size), icon, '--out', path.join(out, 'icons', name)], { stdio: 'ignore' })
}

// ── 4. Web manifest ───────────────────────────────────────────────────────────
fs.writeFileSync(
  path.join(out, 'manifest.webmanifest'),
  JSON.stringify({
    name: 'eSamithi',
    short_name: 'eSamithi',
    description: 'Your samithi membership, contributions, loans and notices.',
    id: `${base}/`,
    start_url: `${base}/`,
    scope: `${base}/`,
    display: 'standalone',
    orientation: 'portrait',
    theme_color: THEME,
    background_color: BACKGROUND,
    lang: 'si',
    icons: [
      { src: `${base}/icons/icon-192.png`, sizes: '192x192', type: 'image/png', purpose: 'any maskable' },
      { src: `${base}/icons/icon-512.png`, sizes: '512x512', type: 'image/png', purpose: 'any maskable' }
    ]
  }, null, 2)
)

// ── 5. iOS tags in index.html ─────────────────────────────────────────────────
const indexPath = path.join(out, 'index.html')
let html = fs.readFileSync(indexPath, 'utf8')
html = html.replace(/<meta name="viewport"[^>]*>/, '')
const head = [
  // viewport-fit=cover: draw under the notch and home bar; screens pad with the safe-area insets
  '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />',
  `<link rel="manifest" href="${base}/manifest.webmanifest" />`,
  `<link rel="apple-touch-icon" href="${base}/icons/apple-touch-icon.png" />`,
  '<meta name="apple-mobile-web-app-capable" content="yes" />',
  '<meta name="mobile-web-app-capable" content="yes" />',
  '<meta name="apple-mobile-web-app-title" content="eSamithi" />',
  '<meta name="apple-mobile-web-app-status-bar-style" content="default" />',
  `<meta name="theme-color" content="${THEME}" />`,
  '<meta name="format-detection" content="telephone=no" />',
  `<meta name="esamithi-build" content="${build}" />`
].join('\n    ')
html = html.replace('</head>', `    ${head}\n  </head>`)
fs.writeFileSync(indexPath, html)

// ── 6. Service worker ─────────────────────────────────────────────────────────
// Precache the app shell, code, fonts and icons. Never API replies or signed
// file links: those are private and always come from the network (§2.4, §9).
const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const full = path.join(dir, e.name)
  return e.isDirectory() ? walk(full) : [full]
})
// Only what opening the app needs: each screen's own code is cached the first
// time it is opened, and the icon-font families the app never draws (only
// Ionicons is used) are left out.
const files = walk(out).map((f) => path.relative(out, f).split(path.sep).join('/'))
const precache = files
  .filter((f) => f === 'index.html' || f === 'manifest.webmanifest' || f.startsWith('icons/') ||
    /^_expo\/static\/(js\/web\/(entry|__common|__expo-metro-runtime)-|css\/)/.test(f) ||
    /assets\/fonts\/.+\.ttf$/.test(f) || /\/Ionicons\.[0-9a-f]+\.ttf$/.test(f))
  .filter((f) => !f.endsWith('.map'))
  .sort()
if (files.some((f) => f.includes('Volumes') || f.includes('Users'))) {
  console.error('✗ an exported path names a folder on this computer'); process.exit(1)
}
const hash = createHash('sha256')
for (const f of precache) hash.update(f).update(fs.readFileSync(path.join(out, f)))
const version = hash.digest('hex').slice(0, 12)
const sw = fs.readFileSync(path.join(root, 'scripts', 'member-web-sw.js'), 'utf8')
  .replace('__VERSION__', version)
  .replace('__BASE__', base)
  .replace('__PRECACHE__', JSON.stringify(precache.map((f) => `${base}/${f}`)))
fs.writeFileSync(path.join(out, 'sw.js'), sw)
fs.writeFileSync(path.join(out, 'build.json'), JSON.stringify({ env, build, version, files: precache.length }, null, 2))

const kb = (n) => `${Math.round(n / 1024)} KB`
const total = precache.reduce((n, f) => n + fs.statSync(path.join(out, f)).size, 0)
console.log(`── done: ${out}`)
console.log(`   build ${build}, service worker ${version}, precache ${precache.length} files (${kb(total)})`)
