// Checks the built site in dist/ (spec §12): every internal link and asset
// resolves, every English page has its Sinhala twin (and back), every <img>
// has an alt attribute, and each page has exactly one <h1>.
import { readdirSync, readFileSync, existsSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'

const dist = resolve(import.meta.dirname, '../dist')
if (!existsSync(dist)) { console.error('dist/ missing: run npm run build first'); process.exit(1) }
const html = []
const walk = (d) => readdirSync(d).forEach((f) => { const p = join(d, f); statSync(p).isDirectory() ? walk(p) : p.endsWith('.html') && html.push(p) })
walk(dist)

// Served by nginx, not by the build (deploy/prod/nginx/site.conf).
const external = [/^\/api\//, /^\/downloads\//, /^\/media\//, /^\/(app|iphone|wa)$/]
const problems = []
const exists = (url) => {
  const clean = decodeURIComponent(url.split('#')[0].split('?')[0])
  if (!clean || external.some((r) => r.test(clean))) return true
  const p = join(dist, clean)
  return existsSync(p) && (statSync(p).isFile() || existsSync(join(p, 'index.html')))
}
for (const file of html) {
  const rel = '/' + file.slice(dist.length + 1).replace(/index\.html$/, '')
  const src = readFileSync(file, 'utf8')
  for (const m of src.matchAll(/\s(?:href|src)="(\/[^"/][^"]*|\/)"/g)) if (!exists(m[1])) problems.push(`${rel}: broken link ${m[1]}`)
  for (const m of src.matchAll(/srcset="([^"]+)"/g)) for (const part of m[1].split(',')) { const u = part.trim().split(' ')[0]; if (u.startsWith('/') && !exists(u)) problems.push(`${rel}: broken srcset ${u}`) }
  for (const m of src.matchAll(/<img\b[^>]*>/g)) if (!/\salt(?:=|[\s/>])/.test(m[0])) problems.push(`${rel}: <img> without alt`)
  const h1 = (src.match(/<h1\b/g) || []).length
  if (h1 !== 1 && !rel.endsWith('.html')) problems.push(`${rel}: ${h1} <h1> elements`)
  if (rel.endsWith('.html')) continue
  const twin = rel.startsWith('/si/') ? rel.slice(3) : '/si' + rel
  if (!/\/404\/$/.test(rel) && !exists(twin)) problems.push(`${rel}: no language twin at ${twin}`)
}
console.log(`${html.length} pages checked`)
if (problems.length) { console.error(problems.join('\n')); process.exit(1) }
console.log('all good')
