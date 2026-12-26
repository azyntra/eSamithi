import type { Loan } from './types'

// Before loans had a ledger page of their own, the office typed the number in
// the purpose box. A purpose that is only a number is offered as the page; it
// is never saved without the office pressing Save.
export const pageFromPurpose = (l: Pick<Loan, 'purpose' | 'ledger_page'>): string => {
  const text = (l.purpose ?? '').trim()
  return !l.ledger_page && /^\d{1,5}$/.test(text) ? text : ''
}

/** What the box shows: what was typed, else the page, else the offer */
export const pageShown = (l: Loan, typed: Record<number, string>): string => typed[l.id] ?? l.ledger_page ?? pageFromPurpose(l)

/** The loans to save. An emptied box is left as it was, never erased. */
export function pagesToSave(loans: Loan[], typed: Record<number, string>): { id: number; page: string }[] {
  return loans.flatMap((l) => {
    const page = pageShown(l, typed).trim()
    return page && page !== l.ledger_page ? [{ id: l.id, page }] : []
  })
}

/** Numbers on more than one loan: worth a second look, not an error */
export function repeatedPages(loans: Loan[], typed: Record<number, string>): Set<string> {
  const seen = new Set<string>()
  const twice = new Set<string>()
  for (const l of loans) {
    const page = pageShown(l, typed).trim()
    if (page) (seen.has(page) ? twice : seen).add(page)
  }
  return twice
}
