import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { CirclePlus } from 'lucide-react'
import { MemberPicker } from '@/components/MemberPicker'
import { RupeeInput, centsToRupees, rupeesToCents } from '@/components/RupeeInput'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect } from '@/components/ui/native-select'
import { useWallets } from '@/features/wallet/queries'
import { errorMessage } from '@/lib/api/errors'
import { formatCurrency, formatRupees } from '@/lib/format/currency'
import { formatDate, todayIso } from '@/lib/format/dates'
import { useDebouncedValue } from '@/lib/hooks/useDebouncedValue'
import { useT } from '@/lib/i18n'
import { memberLabel } from '@/lib/members'
import { cn } from '@/lib/utils'
import { useLoan, useTopupLoan, useTopupPreview } from '../queries'
import { balanceOf, type Loan, type TopupResult } from '../types'

// Lend more on the same loan (docs/LOAN-TOP-UP-REQUIREMENTS.md §7.1). The
// server works everything out (arrears settled, cash to hand over, the new
// principal, the next interest, the loan limit) and the window only shows it,
// so what the officer confirms is what is saved.
export function TopUpLoanDialog({ loan, initialCents = 0, onOpenChange, onDone }: { loan: Loan | null; initialCents?: number; onOpenChange: (o: boolean) => void; onDone?: (r: TopupResult) => void }) {
  const { t, lang } = useT()
  const open = Boolean(loan)
  const wallets = useWallets()
  const detail = useLoan(loan?.id ?? 0, open)
  const save = useTopupLoan(loan?.id ?? 0)
  const activeWallets = useMemo(() => (wallets.data ?? []).filter((w) => Number(w.is_active) === 1), [wallets.data])
  const [amount, setAmount] = useState('')
  const [date, setDate] = useState(todayIso())
  const [walletId, setWalletId] = useState('')
  const [reference, setReference] = useState('')
  const [notes, setNotes] = useState('')
  const [guarantors, setGuarantors] = useState<[number | null, number | null] | null>(null)
  const [error, setError] = useState<string | null>(null)
  // One reference per opening: a retry after a lost answer is not a second top-up
  const clientRef = useRef('')

  useEffect(() => {
    if (!open) return
    setAmount(initialCents > 0 ? centsToRupees(initialCents) : '')
    setDate(todayIso())
    setWalletId('')
    setReference('')
    setNotes('')
    setGuarantors(null)
    setError(null)
    clientRef.current = crypto.randomUUID()
  }, [open, initialCents])

  const cents = Math.max(0, rupeesToCents(amount))
  const debounced = useDebouncedValue(cents, 250)
  const preview = useTopupPreview(loan?.id ?? 0, date, debounced, Number(walletId) || null, open)
  const p = preview.data && preview.data.date === date ? preview.data : null
  const fresh = p && debounced === cents && p.amount === cents ? p : null
  const dateError = preview.isError ? errorMessage(preview.error) : null
  const owed = p?.before ?? (loan ? { fines_owed: loan.fines_owed, interest_owed: loan.interest_owed, principal_owed: loan.principal_owed } : { fines_owed: 0, interest_owed: 0, principal_owed: 0 })
  const serverError = fresh?.error ?? null

  // The loan's own guarantors, until the officer changes one
  const current = detail.data && detail.data.id === loan?.id ? detail.data.guarantors : null
  const chosen: [number | null, number | null] = guarantors ?? [current?.[0]?.id ?? null, current?.[1]?.id ?? null]
  const setGuarantor = (i: 0 | 1, v: number | null) => {
    setGuarantors(i === 0 ? [v, chosen[1]] : [chosen[0], v])
    setError(null)
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!loan || !fresh) return
    if (dateError) return setError(dateError)
    if (!walletId) return setError(t('ltop.selectWallet'))
    if (serverError) return setError(serverError)
    if (!chosen[0] || !chosen[1]) return setError(t('lform.twoGuarantors'))
    if (chosen[0] === chosen[1]) return setError(t('lform.guarantorsDifferent'))
    try {
      const r = await save.mutateAsync({
        amount: cents,
        date,
        wallet_id: Number(walletId),
        reference: reference.trim() || null,
        notes: notes.trim() || null,
        ...(guarantors ? { guarantor_ids: [chosen[0], chosen[1]] } : {}),
        client_ref: clientRef.current
      })
      onOpenChange(false)
      onDone?.(r)
    } catch (err) {
      setError(errorMessage(err, t('ltop.failed')))
    }
  }

  const exclude = (other: number | null) => [loan?.member_id, other].filter((x): x is number => Boolean(x))

  return (
    <Dialog open={open} onOpenChange={(o) => !save.isPending && onOpenChange(o)}>
      <DialogContent className="sm:max-w-2xl">
        <form onSubmit={submit} className="contents">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <CirclePlus className="size-5 text-primary" /> {t('ltop.title')}
            </DialogTitle>
            <DialogDescription>{loan ? `${memberLabel({ full_name: loan.member_name }, t('members.unnamed'))} · ${t('ltop.loanNo', { id: loan.id })}` : ''}</DialogDescription>
          </DialogHeader>

          <div className="rounded-xl border border-border bg-muted/40 px-4 py-3" aria-busy={preview.isFetching || undefined} data-testid="topup-balance">
            <div className="mb-1 flex items-center justify-between text-xs font-semibold text-primary">
              <span>{t('lpay.balanceOn', { date: formatDate(date, lang) })}</span>
              {preview.isFetching && <span className="font-normal text-muted-foreground">{t('lpay.checking')}</span>}
            </div>
            <Row label={t('lform.outstandingFine')} value={formatCurrency(owed.fines_owed)} />
            <Row label={t('lform.outstandingInterest')} value={formatCurrency(owed.interest_owed)} />
            <Row label={t('lform.remainingPrincipal')} value={formatCurrency(owed.principal_owed)} />
            <Row label={t('lform.totalOutstanding')} value={formatCurrency(balanceOf(owed))} strong />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid content-start gap-1.5">
              <Label htmlFor="topup-amount">
                {t('ltop.amount')} <span className="text-danger">*</span>
              </Label>
              <RupeeInput id="topup-amount" autoFocus value={amount} onChange={(v) => { setAmount(v); setError(null) }} />
              {p?.headroom != null && <p className="text-xs text-subtle-foreground">{t('lform.maxLimitHint', { max: formatRupees(Math.max(0, p.headroom)) })}</p>}
            </div>
            <div className="grid content-start gap-1.5">
              <Label htmlFor="topup-date">
                {t('common.date')} <span className="text-danger">*</span>
              </Label>
              <Input id="topup-date" type="date" max={todayIso()} value={date} onChange={(e) => { setDate(e.target.value); setError(null) }} aria-invalid={dateError ? true : undefined} />
              {dateError && <p className="text-xs font-medium text-danger">{dateError}</p>}
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="topup-wallet">
                {t('ltop.payFrom')} <span className="text-danger">*</span>
              </Label>
              <NativeSelect id="topup-wallet" value={walletId} disabled={wallets.isPending} aria-busy={wallets.isPending || undefined} onChange={(e) => { setWalletId(e.target.value); setError(null) }}>
                <option value="">{wallets.isPending ? t('common.loading') : t('wform.selectWallet')}</option>
                {activeWallets.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="topup-ref">{t('ltop.reference')}</Label>
              <Input id="topup-ref" maxLength={50} autoComplete="off" className="font-mono" value={reference} onChange={(e) => setReference(e.target.value)} />
            </div>
          </div>

          {cents > 0 && fresh && (
            <div className="rounded-xl border border-dashed border-border px-4 py-3" data-testid="topup-summary">
              <Row label={t('ltop.settled')} hint={fresh.arrears > 0 ? t('ltop.settledParts', { fine: formatCurrency(fresh.before.fines_owed), interest: formatCurrency(fresh.before.interest_owed) }) : undefined} value={`− ${formatCurrency(fresh.arrears)}`} />
              <Row label={t('ltop.cash')} value={formatCurrency(fresh.cash_to_member)} strong />
              <Row label={t('ltop.newPrincipal')} value={formatCurrency(fresh.new_principal)} />
              <Row label={t('ltop.nextInterest', { date: formatDate(fresh.next_charge.date, lang) })} value={formatCurrency(fresh.next_charge.amount)} />
              {serverError && !error && <p className="mt-1 text-xs font-medium text-danger">{serverError}</p>}
              {fresh.later_payments > 0 && <p className="mt-1 text-xs font-medium text-warning">{t('ltop.laterResplit', { count: fresh.later_payments })}</p>}
            </div>
          )}

          <div className="grid gap-2">
            <p className="text-xs text-muted-foreground">{t('ltop.guarantorsHint')}</p>
            <div className="grid gap-4 sm:grid-cols-2">
              {([0, 1] as const).map((i) => (
                <div key={i} className="grid min-w-0 grid-cols-1 gap-1.5">
                  <Label htmlFor={`topup-g${i}`}>{i === 0 ? t('lform.guarantor1') : t('lform.guarantor2')}</Label>
                  <MemberPicker id={`topup-g${i}`} value={chosen[i]} disabled={!current} onChange={(v) => setGuarantor(i, v)} exclude={exclude(chosen[i === 0 ? 1 : 0])} placeholder={i === 0 ? t('lform.selectGuarantor1') : t('lform.selectGuarantor2')} />
                </div>
              ))}
            </div>
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="topup-notes">{t('lform.notesLabel')}</Label>
            <Input id="topup-notes" maxLength={255} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>

          {error && (
            <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm font-medium text-danger">
              {error}
            </p>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={save.isPending}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" loading={save.isPending} disabled={cents <= 0 || !fresh || !current || Boolean(dateError) || Boolean(serverError)}>
              {fresh && cents > 0 && !serverError ? t('ltop.confirm', { amount: formatCurrency(fresh.cash_to_member) }) : t('ltop.button')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function Row({ label, hint, value, strong }: { label: string; hint?: string; value: string; strong?: boolean }) {
  return (
    <div className={cn('flex items-start justify-between gap-3 py-1 text-sm', strong && 'font-semibold')}>
      <span className={strong ? undefined : 'text-muted-foreground'}>
        {label}
        {hint && <span className="block text-[11px] text-subtle-foreground">{hint}</span>}
      </span>
      <span className="tnum shrink-0 font-medium">{value}</span>
    </div>
  )
}
