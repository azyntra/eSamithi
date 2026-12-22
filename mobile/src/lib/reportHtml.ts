import { formatCurrency } from './money'

// A plain, printable page for a report (OFFICER-ROLES §6.11 "Share PDF"):
// black on white, A4, the society's name on top, in the reader's language.
// Kept out of the screen files so the design-token gate (literal colours) is
// about screens only.

const esc = (s: string | number | null | undefined): string =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))

export interface ReportTable {
  title: string
  rows: Array<[string, string]>
  total?: [string, string]
}

export function reportHtml({ society, title, subtitle, tables, footer }: {
  society: string
  title: string
  subtitle?: string
  tables: ReportTable[]
  footer: string
}): string {
  const table = (t: ReportTable): string => `
    <h2>${esc(t.title)}</h2>
    <table>
      ${t.rows.map(([a, b]) => `<tr><td>${esc(a)}</td><td class="n">${esc(b)}</td></tr>`).join('')}
      ${t.total ? `<tr class="t"><td>${esc(t.total[0])}</td><td class="n">${esc(t.total[1])}</td></tr>` : ''}
    </table>`
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>
  @page { size: A4; margin: 18mm; }
  body { font-family: 'Noto Sans Sinhala', 'Iskoola Pota', system-ui, sans-serif; color: #111; font-size: 12pt; }
  .soc { font-size: 10pt; color: #555; }
  h1 { font-size: 18pt; margin: 4px 0 2px; }
  .sub { color: #555; margin-bottom: 14px; }
  h2 { font-size: 13pt; margin: 18px 0 6px; }
  table { width: 100%; border-collapse: collapse; }
  td { padding: 6px 4px; border-bottom: 1px solid #ddd; }
  td.n { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
  tr.t td { font-weight: 700; border-top: 2px solid #111; border-bottom: none; }
  .foot { margin-top: 24px; font-size: 9pt; color: #555; }
</style></head><body>
  <div class="soc">${esc(society)}</div>
  <h1>${esc(title)}</h1>
  ${subtitle ? `<div class="sub">${esc(subtitle)}</div>` : ''}
  ${tables.map(table).join('')}
  <div class="foot">${esc(footer)}</div>
</body></html>`
}

export const rs = (cents: number): string => formatCurrency(cents)
