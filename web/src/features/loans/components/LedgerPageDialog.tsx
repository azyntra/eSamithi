import { useEffect, useState, type FormEvent } from 'react'
import { BookOpen } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { errorMessage } from '@/lib/api/errors'
import { formatDate } from '@/lib/format/dates'
import { useT } from '@/lib/i18n'
import { memberLabel } from '@/lib/members'
import { useLoan, useSetLedgerPage } from '../queries'
import type { Loan } from '../types'

// The paper book page a loan's payments are written on. When the page is full
// the loan moves to a new one; the old numbers stay listed here for the
// office, and no figure on the loan changes.
export function LedgerPageDialog({ loan, onOpenChange }: { loan: Pick<Loan, 'id' | 'member_name' | 'ledger_page'> | null; onOpenChange: (o: boolean) => void }) {
  const { t, lang } = useT()
  const open = Boolean(loan)
  const detail = useLoan(loan?.id ?? 0, open)
  const save = useSetLedgerPage(loan?.id ?? 0)
  const [page, setPage] = useState('')
  const [error, setError] = useState<string | null>(null)
  const now = detail.data?.ledger_page ?? loan?.ledger_page ?? ''
  useEffect(() => {
    if (open) {
      setPage('')
      setError(null)
    }
  }, [open])

  const history = detail.data?.ledger_pages ?? []
  const next = page.trim()
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!next || next === now) return
    try {
      await save.mutateAsync(next)
      toast.success(t('lpg.saved', { page: next }))
      onOpenChange(false)
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !save.isPending && onOpenChange(o)}>
      <DialogContent className="sm:max-w-sm">
        <form onSubmit={submit} className="contents">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <BookOpen className="size-5 text-primary" /> {now ? t('lpg.change') : t('lpg.add')}
            </DialogTitle>
            <DialogDescription>{loan ? memberLabel({ full_name: loan.member_name }, t('members.unnamed')) : ''}</DialogDescription>
          </DialogHeader>
          {now && (
            <div className="flex items-center justify-between rounded-lg bg-muted/60 px-3 py-2 text-sm">
              <span className="text-muted-foreground">{t('lpg.current')}</span>
              <span className="tnum font-semibold">{now}</span>
            </div>
          )}
          <div className="grid gap-1.5">
            <Label htmlFor="ledger-page">{now ? t('lpg.new') : t('lpg.label')}</Label>
            <Input id="ledger-page" autoFocus autoComplete="off" maxLength={50} className="tnum" value={page} onChange={(e) => { setPage(e.target.value); setError(null) }} placeholder={t('lpg.placeholder')} />
            <p className="text-xs text-subtle-foreground">{t('lpg.hint')}</p>
          </div>
          {history.length > 0 && (
            <div className="grid gap-1 border-t border-border pt-3 text-xs" data-testid="ledger-history">
              <div className="font-semibold">{t('lpg.history')}</div>
              {history.map((h) => (
                <div key={h.id} className="flex items-baseline justify-between gap-3">
                  <span className="tnum">{h.page_from ? `${h.page_from} → ${h.page_to ?? '—'}` : (h.page_to ?? '—')}</span>
                  <span className="text-right text-muted-foreground">
                    <span className="tnum">{formatDate(String(h.changed_at).slice(0, 10), lang)}</span>
                    {h.changed_by_name ? ` · ${h.changed_by_name}` : ''}
                  </span>
                </div>
              ))}
            </div>
          )}
          {error && (
            <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm font-medium text-danger">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={save.isPending}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" loading={save.isPending} disabled={!next || next === now}>
              {t('common.save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** "Ledger page 12" with the pencil's job: opens the dialog above */
export function LedgerPageButton({ page, onClick }: { page?: string | null; onClick: () => void }) {
  const { t } = useT()
  return (
    <Button type="button" variant="outline" size="sm" className="h-7 gap-1.5 px-2.5 text-xs" onClick={onClick} aria-label={page ? `${t('lpg.change')}: ${page}` : t('lpg.add')}>
      <BookOpen className="size-3.5 text-primary" />
      {page ? (
        <>
          {t('lpg.label')} <span className="tnum font-semibold">{page}</span>
        </>
      ) : (
        t('lpg.add')
      )}
    </Button>
  )
}
