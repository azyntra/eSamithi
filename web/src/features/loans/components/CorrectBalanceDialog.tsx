import { useEffect, useRef, useState, type FormEvent } from 'react'
import { PencilLine } from 'lucide-react'
import { toast } from 'sonner'
import { centsToRupees, RupeeInput, rupeesToCents } from '@/components/RupeeInput'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { errorMessage } from '@/lib/api/errors'
import { formatCurrency } from '@/lib/format/currency'
import { formatDate, todayIso } from '@/lib/format/dates'
import { useT } from '@/lib/i18n'
import { memberLabel } from '@/lib/members'
import { useAdjustLoan, useRepayPreview } from '../queries'
import type { Loan } from '../types'

export type CorrectField = 'interest' | 'fines'

// Set a loan's interest and/or fine owed to the paper book's figure on a date
// (server: POST /loans/:id/adjustments). The figure is set, not added; later
// payments are split again on the corrected balance, and the correction shows
// in the loan's history with the reason and who saved it, where it can be
// undone. Opened from the pencil on the loan page's cards and in the
// repayment dialog.
export function CorrectBalanceDialog({
  loan,
  field,
  date: initialDate,
  onOpenChange
}: {
  loan: Loan | null
  field: CorrectField | null
  date?: string
  onOpenChange: (open: boolean) => void
}) {
  const { t, lang } = useT()
  const open = Boolean(loan && field)
  const adjust = useAdjustLoan(loan?.id ?? 0)
  const [date, setDate] = useState(todayIso())
  const [interest, setInterest] = useState('')
  const [fines, setFines] = useState('')
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  // Fields the officer has typed in keep their value when the date changes
  const touched = useRef<{ interest: boolean; fines: boolean }>({ interest: false, fines: false })

  useEffect(() => {
    if (open) {
      setDate(initialDate || todayIso())
      setInterest('')
      setFines('')
      setReason('')
      setError(null)
      touched.current = { interest: false, fines: false }
    }
  }, [open, initialDate])

  // The system's figures on the chosen date (a nil payment's preview)
  const preview = useRepayPreview(loan?.id ?? 0, date, 0, open)
  const p = preview.data && preview.data.date === date ? preview.data : null
  const dateError = preview.isError ? errorMessage(preview.error) : null
  const sysInterest = p?.before.interest_owed ?? null
  const sysFines = p?.before.fines_owed ?? null

  useEffect(() => {
    if (sysInterest != null && !touched.current.interest) setInterest(centsToRupees(sysInterest))
    if (sysFines != null && !touched.current.fines) setFines(centsToRupees(sysFines))
  }, [sysInterest, sysFines])

  const newInterest = interest === '' ? null : rupeesToCents(interest)
  const newFines = fines === '' ? null : rupeesToCents(fines)
  const changesInterest = newInterest != null && sysInterest != null && newInterest !== sysInterest
  const changesFines = newFines != null && sysFines != null && newFines !== sysFines
  const changed = changesInterest || changesFines

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!loan) return
    if (dateError) return setError(dateError)
    if (!changed) return setError(t('lcor.noChange'))
    if (reason.trim().length < 3) return setError(t('lcor.reasonRequired'))
    try {
      const r = await adjust.mutateAsync({
        date,
        ...(changesInterest ? { interest_owed: newInterest! } : {}),
        ...(changesFines ? { fines_owed: newFines! } : {}),
        reason: reason.trim()
      })
      toast.success(r.later_payments > 0 ? t('lcor.savedLater', { count: r.later_payments }) : t('lcor.saved'))
      onOpenChange(false)
    } catch (err) {
      setError(errorMessage(err, t('lcor.failed')))
    }
  }

  const fieldBlock = (kind: CorrectField) => {
    const isInterest = kind === 'interest'
    const value = isInterest ? interest : fines
    const sys = isInterest ? sysInterest : sysFines
    const id = `correct-${kind}`
    return (
      <div className="grid gap-1.5">
        <Label htmlFor={id}>{isInterest ? t('lform.outstandingInterest') : t('lform.outstandingFine')}</Label>
        <RupeeInput
          id={id}
          autoFocus={field === kind}
          value={value}
          disabled={sys == null}
          onChange={(v) => {
            touched.current[kind] = true
            if (isInterest) setInterest(v)
            else setFines(v)
            setError(null)
          }}
        />
        <p className="text-xs text-subtle-foreground">{sys == null ? t('lpay.checking') : t('lcor.systemFigure', { amount: formatCurrency(sys) })}</p>
      </div>
    )
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !adjust.isPending && onOpenChange(o)}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="contents">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <PencilLine className="size-5 text-primary" /> {t('lcor.title')}
            </DialogTitle>
            <DialogDescription>{loan ? memberLabel({ full_name: loan.member_name }, t('members.unnamed')) : ''}</DialogDescription>
          </DialogHeader>

          <p className="rounded-lg bg-muted/60 px-3 py-2 text-xs text-muted-foreground">{t('lcor.help')}</p>

          <div className="grid gap-1.5">
            <Label htmlFor="correct-date">
              {t('lcor.asOn')} <span className="text-danger">*</span>
            </Label>
            <Input id="correct-date" type="date" max={todayIso()} value={date} onChange={(e) => { setDate(e.target.value); setError(null) }} aria-invalid={dateError ? true : undefined} />
            {dateError && <p className="text-xs font-medium text-danger">{dateError}</p>}
          </div>

          <div className="grid gap-4 sm:grid-cols-2" aria-busy={preview.isFetching || undefined}>
            {fieldBlock('interest')}
            {fieldBlock('fines')}
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="correct-reason">
              {t('lcor.reason')} <span className="text-danger">*</span>
            </Label>
            <Textarea id="correct-reason" rows={2} maxLength={255} value={reason} onChange={(e) => { setReason(e.target.value); setError(null) }} placeholder={t('lcor.reasonPlaceholder')} />
          </div>

          {p && p.later_payments > 0 && changed && <p className="text-xs font-medium text-warning">{t('lcor.laterResplit', { count: p.later_payments, date: formatDate(date, lang) })}</p>}

          {error && (
            <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm font-medium text-danger">
              {error}
            </p>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={adjust.isPending}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" loading={adjust.isPending} disabled={!changed || Boolean(dateError) || reason.trim().length < 3}>
              {t('lcor.save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** The pencil that opens the correction dialog */
export function CorrectPencil({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button type="button" variant="ghost" size="icon-sm" className="size-7 text-muted-foreground hover:text-primary" aria-label={label} title={label} onClick={onClick}>
      <PencilLine className="size-4" />
    </Button>
  )
}
