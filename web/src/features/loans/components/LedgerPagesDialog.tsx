import { useMemo, useState, type FormEvent, type KeyboardEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { BookOpen, Search } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { errorMessage } from '@/lib/api/errors'
import { qk } from '@/lib/api/queryKeys'
import { formatCurrency } from '@/lib/format/currency'
import { formatDate } from '@/lib/format/dates'
import { useT } from '@/lib/i18n'
import { compareSocietyIds, memberLabel } from '@/lib/members'
import { loansApi } from '../api'
import { pageFromPurpose, pageShown, pagesToSave, repeatedPages } from '../ledgerPages'
import type { Loan } from '../types'

// Loans → Ledger pages: the paper book's page numbers for many loans at once.
export function LedgerPagesDialog({ open, onOpenChange, loans }: { open: boolean; onOpenChange: (open: boolean) => void; loans: Loan[] }) {
  const { t, lang } = useT()
  const qc = useQueryClient()
  const [typed, setTyped] = useState<Record<number, string>>({})
  const [all, setAll] = useState(false)
  const [text, setText] = useState('')
  const [saving, setSaving] = useState<{ done: number; total: number } | null>(null)
  const [error, setError] = useState<string | null>(null)

  const inOrder = useMemo(() => [...loans].sort((a, b) => compareSocietyIds(a.member_society_id, b.member_society_id) || a.id - b.id), [loans])
  const missing = inOrder.filter((l) => !l.ledger_page)
  const query = text.trim().toLowerCase()
  const shown = (all ? inOrder : missing).filter((l) => !query || [l.member_name, l.member_society_id, pageShown(l, typed)].some((v) => v?.toLowerCase().includes(query)))
  // Every change is saved, also one the search is hiding now
  const changes = pagesToSave(loans, typed)
  const twice = repeatedPages(loans, typed)

  const close = (o: boolean) => {
    if (saving) return
    if (!o) {
      setTyped({})
      setText('')
      setAll(false)
      setError(null)
    }
    onOpenChange(o)
  }

  // Enter goes to the next box, like the paper book, and does not save
  const nextBox = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return
    e.preventDefault()
    const boxes = [...(e.currentTarget.form?.querySelectorAll<HTMLInputElement>('input[data-page]') ?? [])]
    const next = boxes[boxes.indexOf(e.currentTarget) + 1]
    next?.focus()
    next?.select()
  }

  const save = async (e: FormEvent) => {
    e.preventDefault()
    if (!changes.length || saving) return
    setError(null)
    let done = 0
    try {
      for (const c of changes) {
        setSaving({ done, total: changes.length })
        await loansApi.setLedgerPage(c.id, c.page)
        done++
      }
      toast.success(t('lpg.savedMany', { count: done }))
    } catch (err) {
      setError(`${t('lpg.savedSome', { done, total: changes.length })} ${errorMessage(err)}`)
    }
    await Promise.all([qc.invalidateQueries({ queryKey: qk.loans }), qc.invalidateQueries({ queryKey: ['reports'] }), ...changes.slice(0, done).map((c) => qc.invalidateQueries({ queryKey: qk.loan(c.id) }))])
    setSaving(null)
    if (done === changes.length) close(false)
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="flex max-h-[92vh] flex-col sm:max-w-3xl">
        <form onSubmit={save} className="contents">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <BookOpen className="size-5 text-primary" /> {t('lpg.many')}
            </DialogTitle>
            <DialogDescription>{t('lpg.manyHint')}</DialogDescription>
          </DialogHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative w-full max-w-xs">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()} className="pl-9" placeholder={t('lpg.search')} aria-label={t('lpg.search')} />
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="size-4 accent-primary" checked={all} onChange={(e) => setAll(e.target.checked)} /> {t('lpg.showAll', { count: loans.length })}
            </label>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto rounded-lg border border-border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('reports.member')}</TableHead>
                  <TableHead>{t('loans.issuedDate')}</TableHead>
                  <TableHead className="text-right">{t('lled.amount')}</TableHead>
                  <TableHead className="w-44">{t('lpg.label')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={4} className="py-6 text-center text-muted-foreground">
                      {t(query ? 'lpg.noMatch' : 'lpg.allDone')}
                    </TableCell>
                  </TableRow>
                )}
                {shown.map((l) => {
                  const name = memberLabel({ full_name: l.member_name }, t('members.unnamed'))
                  const page = pageShown(l, typed)
                  const note = twice.has(page.trim()) ? 'lpg.twice' : page && page === pageFromPurpose(l) ? 'lpg.fromPurpose' : null
                  return (
                    <TableRow key={l.id}>
                      <TableCell>
                        <span className="tnum font-semibold">{l.member_society_id}</span> {name}
                      </TableCell>
                      <TableCell className="tnum whitespace-nowrap">{formatDate(l.date_issued, lang)}</TableCell>
                      <TableCell className="tnum text-right whitespace-nowrap">{formatCurrency(l.principal_amount)}</TableCell>
                      <TableCell>
                        <Input data-page className="tnum h-8" maxLength={50} autoComplete="off" disabled={saving !== null} value={page} onChange={(e) => setTyped((s) => ({ ...s, [l.id]: e.target.value }))} onKeyDown={nextBox} aria-label={`${t('lpg.label')}: ${l.member_society_id ?? ''} ${name}`} />
                        {note && <div className={`mt-0.5 text-[11px] ${note === 'lpg.twice' ? 'font-medium text-warning' : 'text-muted-foreground'}`}>{t(note)}</div>}
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </div>
          {error && (
            <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm font-medium text-danger">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => close(false)} disabled={saving !== null}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" loading={saving !== null} disabled={!changes.length}>
              {saving ? t('lpg.saving', saving) : t('lpg.saveMany', { count: changes.length })}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
