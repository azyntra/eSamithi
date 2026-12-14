// Draws the social share cards public/og/og-{en,si}.png (1200×630) from the
// site's own screenshots and fonts. Run after changing the tagline:
//   PW_CHANNEL=chrome node scripts/make-og.mjs
import { chromium } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const here = (p) => resolve(import.meta.dirname, '..', p)
const b64 = (p) => readFileSync(here(p)).toString('base64')
const inter = b64('node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2')
const si = b64('node_modules/@fontsource/noto-sans-sinhala/files/noto-sans-sinhala-sinhala-800-normal.woff2')
const dash = b64('src/assets/screens/dashboard.jpg')
const phone = { en: b64('src/assets/app/home.jpg'), si: b64('src/assets/app/home-si.jpg') }
const text = {
  en: { k: 'For welfare societies in Sri Lanka', a: 'Your samithi,', b: 'without the paper books', s: 'Office web app · Member app · Sinhala and English' },
  // Same wording as home.eyebrow / h1a / h1b in src/i18n/si.ts.
  si: { k: 'ශ්‍රී ලංකාවේ සුබසාධක සමිති සඳහා', a: 'කඩදාසි පොත් නැති', b: 'ඔබේ සමිතිය', s: 'කාර්යාල වෙබ් ඇප් එක · සාමාජික ඇප් එක · සිංහල සහ ඉංග්‍රීසි' }
}
const html = (lang) => `<!doctype html><html lang="${lang}"><head><style>
@font-face { font-family: I; src: url(data:font/woff2;base64,${inter}) format('woff2'); font-weight: 100 900; }
@font-face { font-family: S; src: url(data:font/woff2;base64,${si}) format('woff2'); font-weight: 800; }
* { margin: 0; box-sizing: border-box; }
body { width: 1200px; height: 630px; overflow: hidden; background: #060B1A; color: #fff; font-family: ${lang === 'si' ? 'S, I' : 'I'}, sans-serif; position: relative; }
.a { position: absolute; inset: -20%; background: radial-gradient(38% 34% at 18% 28%, rgba(43,91,255,.6), transparent 70%), radial-gradient(34% 30% at 82% 18%, rgba(0,205,184,.42), transparent 70%), radial-gradient(30% 28% at 60% 85%, rgba(124,92,255,.3), transparent 70%); filter: blur(30px); }
.c { position: absolute; left: 64px; top: 70px; width: 600px; }
.logo { display: flex; align-items: center; gap: 14px; font: 800 30px I; letter-spacing: -.02em; }
.logo i { width: 52px; height: 52px; border-radius: 14px; background: linear-gradient(135deg,#3B82F6,#1D5FD6); display: grid; place-items: center; font-style: normal; font-size: 24px; }
.k { margin-top: 54px; font: 700 20px ${lang === 'si' ? 'S' : 'I'}; letter-spacing: ${lang === 'si' ? 0 : '.08em'}; text-transform: uppercase; color: #8FE9DD; }
h1 { margin-top: 16px; font-size: ${lang === 'si' ? 58 : 66}px; line-height: ${lang === 'si' ? 1.32 : 1.05}; font-weight: 800; letter-spacing: ${lang === 'si' ? 0 : '-.03em'}; }
h1 span { background: linear-gradient(110deg,#6E95FF,#00CDB8 90%); -webkit-background-clip: text; color: transparent; }
.s { margin-top: 26px; font-size: 22px; color: rgba(255,255,255,.75); }
.br { position: absolute; left: 680px; top: 92px; width: 640px; border-radius: 16px; overflow: hidden; border: 1px solid rgba(255,255,255,.18); box-shadow: 0 40px 100px -20px rgba(43,91,255,.7); }
.br img { width: 100%; display: block; }
.ph { position: absolute; left: 960px; top: 250px; width: 190px; padding: 7px; border-radius: 32px; background: #0E1430; border: 1px solid rgba(255,255,255,.25); transform: rotate(3deg); box-shadow: 0 30px 60px -20px rgba(0,0,0,.8); }
.ph img { width: 100%; border-radius: 26px; display: block; }
.u { position: absolute; left: 64px; bottom: 54px; font: 600 22px I; color: rgba(255,255,255,.6); }
</style></head><body><div class="a"></div>
<div class="c"><div class="logo"><i>eS</i>eSamithi</div><div class="k">${text[lang].k}</div>
<h1>${text[lang].a}<br><span>${text[lang].b}</span></h1><p class="s">${text[lang].s}</p></div>
<div class="br"><img src="data:image/jpeg;base64,${dash}"></div>
<div class="ph"><img src="data:image/jpeg;base64,${phone[lang]}"></div>
<div class="u">esamithi.com</div></body></html>`

const browser = await chromium.launch(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {})
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } })
for (const lang of ['en', 'si']) {
  await page.setContent(html(lang), { waitUntil: 'load' })
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: here(`public/og/og-${lang}.png`) })
  console.log(`public/og/og-${lang}.png`)
}
await browser.close()
