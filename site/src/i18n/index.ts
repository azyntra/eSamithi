import { en, type Dict } from './en'
import { si } from './si'

export type Lang = 'en' | 'si'
export const LANGS: Lang[] = ['en', 'si']
export const dicts: Record<Lang, Dict> = { en, si }
export const t = (lang: Lang): Dict => dicts[lang]

// Pages live at /<slug>/ in English and /si/<slug>/ in Sinhala (§4.1).
// Slugs stay English in every language so shared links never break.
export function path(lang: Lang, slug = ''): string {
  const clean = slug.replace(/^\/+|\/+$/g, '')
  const tail = clean ? `${clean}/` : ''
  return lang === 'si' ? `/si/${tail}` : `/${tail}`
}

export function other(lang: Lang): Lang {
  return lang === 'si' ? 'en' : 'si'
}

export const fill = (s: string, vars: Record<string, string | number>): string =>
  s.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''))

export const SITE = 'https://esamithi.com'
export const LINKS = {
  office: 'https://app.esamithi.com',
  memberWeb: 'https://m.esamithi.com',
  play: 'https://play.google.com/store/apps/details?id=lk.esamithi.member',
  whatsappNumber: '94773492658',
  phoneDisplay: '077 349 2658',
  phoneTel: '+94773492658',
  azyntra: 'https://azyntra.io'
}
export const wa = (msg: string): string => `https://wa.me/${LINKS.whatsappNumber}?text=${encodeURIComponent(msg)}`
