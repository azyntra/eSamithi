import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { HandCoins } from 'lucide-react'
import { toast } from 'sonner'
import { RupeeInput, centsToRupees, rupeesToCents } from '@/components/RupeeInput'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect } from '@/components/ui/native-select'
import { useWallets } from '@/features/wallet/queries'
import { errorMessage } from '@/lib/api/errors'
import { formatCurrency } from '@/lib/format/currency'
import { formatDate, todayIso } from '@/lib/format/dates'
import { useDebouncedValue } from '@/lib/hooks/useDebouncedValue'
import { useT } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { useLoan, useRepayLoan, useRepayPreview } from '../queries'
import { CorrectBalanceDialog, CorrectPencil, type CorrectField } from './CorrectBalanceDialog'
import { LedgerPageButton, LedgerPageDialog } from './LedgerPageDialog'
import { balanceOf, type Loan, type PaymentMethod, type RepayResult } from '../types'
import { memberLabel } from '@/lib/members'

// Repayments are applied fine → interest → principal on the balance of the
// payment's own date. The server works that balance out (a paper bill entered
// late is split as it would have been on the day) and the dialog shows it,
// with the split, before the officer commits (FR-6.4). "Split by hand" lets the
// officer type all three parts from the paper bill (fine, interest, principal);
// the repayment amount is then their total. The server refuses a part that is
// more than is owed for it on that date.
export function RepayLoanDialog({ loan, onOpenChange, onRepaid }: { loan: Loan | null; onOpenChange: (o: boolean) => void; onRepaid?: (r: RepayResult) => void }) {
  const { t, lang } = useT()
  const wallets = useWallets()
  const repay = useRepayLoan(loan?.id ?? 0)
  const activeWallets = useMemo(() => (wallets.data ?? []).filter((w) => Number(w.is_active) === 1), [wallets.data])
  const [amount, setAmount] = useState('')
  const [walletId, setWalletId] = useState('')
  const [method, setMethod] = useState<PaymentMethod>('Cash')
  const [date, setDate] = useState(todayIso())
  const [billNo, setBillNo] = useState('')
  const [notes, setNotes] = useState('')
  const [byHand, setByHand] = useState(false)
  const [finePart, setFinePart] = useState('')
  const [interestPart, setInterestPart] = useState('')
  const [principalPart, setPrincipalPart] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [correcting, setCorrecting] = useState<CorrectField | null>(null)
  const [paging, setPaging] = useState(false)
  const open = Boolean(loan)
  const detail = useLoan(loan?.id ?? 0, open)
  const ledgerPage = detail.data && detail.data.id === loan?.id ? detail.data.ledger_page : loan?.ledger_page

  useEffect(() => {
    if (open) {
      setAmount('')
      setWalletId('')
      setMethod('Cash')
      setDate(todayIso())
      setBillNo('')
      setNotes('')
      setByHand(false)
      setFinePart('')
      setInterestPart('')
      setPrincipalPart('')
      setError(null)
      setCorrecting(null)
      setPaging(false)
    }
  }, [open])

  // By hand, the three parts are typed and the amount is their total
  const parts = { fines: Math.max(0, rupeesToCents(finePart)), interest: Math.max(0, rupeesToCents(interestPart)), principal: Math.max(0, rupeesToCents(principalPart)) }
  const cents = byHand ? parts.fines + parts.interest + parts.principal : Math.max(0, rupeesToCents(amount))
  const chosen = byHand ? parts.principal : null
  const chosenFine = byHand ? parts.fines : null
  const key = `${cents}|${chosen ?? ''}|${chosenFine ?? ''}`
  const debounced = useDebouncedValue(key, 250)
  const settled = debounced === key
  const [debouncedCents, debouncedChosen, debouncedFine] = debounced.split('|').map((v) => (v === '' ? null : Number(v)))
  const preview = useRepayPreview(loan?.id ?? 0, date, debouncedCents ?? 0, open, debouncedChosen, debouncedFine)
  const p = preview.data && preview.data.date === date ? preview.data : null
  const fresh = p && settled && Boolean(p.by_hand) === byHand ? p : null
  // Until the server answers, today's figures (the same thing when the date is today)
  const owed = p ? p.before : loan ? { fines_owed: loan.fines_owed, interest_owed: loan.interest_owed, principal_owed: loan.principal_owed } : { fines_owed: 0, interest_owed: 0, principal_owed: 0 }
  const totalOwed = balanceOf(owed)
  // The automatic split (fine → interest → principal), or the parts typed by hand
  const fines = byHand ? parts.fines : fresh ? fresh.allocation.fines_paid : Math.min(cents, owed.fines_owed)
  const interest = byHand ? parts.interest : fresh ? fresh.allocation.interest_paid : Math.min(cents - fines, owed.interest_owed)
  const principal = byHand ? parts.principal : fresh ? fresh.allocation.principal_paid : Math.min(cents - fines - interest, owed.principal_owed)
  const dateError = preview.isError ? errorMessage(preview.error) : null
  const serverError = fresh ? fresh.error : null
  const toRupees = (c: number) => (c > 0 ? centsToRupees(c) : '')

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!loan) return
    if (!walletId) return setError(t('lform.selectReceiveWallet'))
    if (cents <= 0) return setError(t('lform.repayGtZero'))
    if (dateError) return setError(dateError)
    if (cents > totalOwed) return setError(t('lform.exceedsOutstanding', { total: formatCurrency(totalOwed) }))
    if (serverError) return setError(serverError)
    try {
      const r = await repay.mutateAsync({ amount: cents, wallet_id: Number(walletId), payment_method: method, date, bill_no: billNo.trim() || null, notes: notes.trim() || null, ...(chosen != null ? { principal_part: chosen, fine_part: chosenFine } : {}) })
      toast.success(r.status === 'Paid' ? t('lform.fullySettled') : t('lform.repayRecorded'))
      onRepaid?.(r)
      onOpenChange(false)
    } catch (err) {
      toast.error(errorMessage(err, t('lform.repayFailed')))
    }
  }

  const editLabel = t('lcor.edit')
  const canCorrect = !dateError && !repay.isPending

  return (
    <>
      <Dialog open={open} onOpenChange={(o) => !repay.isPending && onOpenChange(o)}>
        <DialogContent className="sm:max-w-lg">
          <form onSubmit={submit} className="contents">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <HandCoins className="size-5 text-primary" /> {t('lform.repayTitle')}
              </DialogTitle>
              <DialogDescription>{loan ? memberLabel({ full_name: loan.member_name }, t('members.unnamed')) : ''}</DialogDescription>
            </DialogHeader>
            <div className="-mt-2">
              <LedgerPageButton page={ledgerPage} onClick={() => setPaging(true)} />
            </div>

            <div className="rounded-xl border border-border bg-muted/40 px-4 py-3" aria-busy={preview.isFetching || undefined} data-testid="repay-balance">
              <div className="mb-1 flex items-center justify-between text-xs font-semibold text-primary">
                <span>{t('lpay.balanceOn', { date: formatDate(date, lang) })}</span>
                {preview.isFetching && <span className="font-normal text-muted-foreground">{t('lpay.checking')}</span>}
              </div>
              <BalanceRow editLabel={editLabel} label={t('lform.outstandingFine')} value={owed.fines_owed} tone onEdit={canCorrect ? () => setCorrecting('fines') : undefined} />
              <BalanceRow editLabel={editLabel} label={t('lform.outstandingInterest')} value={owed.interest_owed} tone onEdit={canCorrect ? () => setCorrecting('interest') : undefined} />
              <BalanceRow editLabel={editLabel} label={t('lform.remainingPrincipal')} value={owed.principal_owed} />
              <div className="mt-1 flex items-center justify-between border-t border-border pt-2 text-sm font-semibold">
                <span>{t('lform.totalOutstanding')}</span>
                <span className="tnum text-danger">{formatCurrency(totalOwed)}</span>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <Label htmlFor="repay-amount">
                  {t('lform.repayAmount')} <span className="text-danger">*</span>
                </Label>
                <RupeeInput
                  id="repay-amount"
                  autoFocus
                  tone="income"
                  value={byHand ? toRupees(cents) : amount}
                  onChange={(v) => { setAmount(v); setError(null) }}
                  readOnly={byHand}
                  className={byHand ? 'bg-muted/50' : undefined}
                  max={totalOwed / 100}
                  aria-invalid={error ? true : undefined}
                />
                <p className="text-xs text-subtle-foreground">{byHand ? t('lpay.totalOfParts') : t('lform.maxAmountHint', { amount: formatCurrency(totalOwed) })}</p>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="repay-date">
                  {t('common.date')} <span className="text-danger">*</span>
                </Label>
                <Input id="repay-date" type="date" max={todayIso()} value={date} onChange={(e) => { setDate(e.target.value); setError(null) }} aria-invalid={dateError ? true : undefined} />
                {dateError && <p className="text-xs font-medium text-danger">{dateError}</p>}
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="repay-method">{t('lform.paymentMethod')}</Label>
                <NativeSelect id="repay-method" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
                  <option value="Cash">{t('lform.pmCash')}</option>
                  <option value="Bank Transfer">{t('lform.pmBankTransfer')}</option>
                  <option value="Cheque">{t('lform.pmCheque')}</option>
                </NativeSelect>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="repay-wallet">
                  {t('lform.depositToWallet')} <span className="text-danger">*</span>
                </Label>
                <NativeSelect id="repay-wallet" value={walletId} disabled={wallets.isPending} aria-busy={wallets.isPending || undefined} onChange={(e) => { setWalletId(e.target.value); setError(null) }}>
                  <option value="">{wallets.isPending ? t('common.loading') : t('wform.selectWallet')}</option>
                  {activeWallets.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name}
                    </option>
                  ))}
                </NativeSelect>
              </div>
            </div>

            {(cents > 0 || byHand) && (
              <div className="rounded-xl border border-dashed border-border px-4 py-3" data-testid="repay-split">
                <div className="mb-1 flex items-center justify-between gap-3">
                  <span className="text-xs font-semibold text-primary">{byHand ? t('lpay.handAllocation') : t('lform.autoAllocation')}</span>
                  <label className="flex shrink-0 cursor-pointer items-center gap-2 text-xs font-medium">
                    <input
                      type="checkbox"
                      className="size-4 accent-primary"
                      checked={byHand}
                      onChange={(e) => {
                        // Start from the automatic split, so nothing jumps; back
                        // to automatic, the amount stays the total of the parts
                        if (e.target.checked) {
                          setFinePart(toRupees(fines))
                          setInterestPart(toRupees(interest))
                          setPrincipalPart(toRupees(principal))
                        } else {
                          setAmount(toRupees(cents))
                        }
                        setByHand(e.target.checked)
                        setError(null)
                      }}
                    />
                    {t('lpay.splitByHand')}
                  </label>
                </div>
                {byHand ? (
                  <>
                    <PartRow id="repay-fine" label={t('lpay.finePart')} value={finePart} max={owed.fines_owed} onChange={(v) => { setFinePart(v); setError(null) }} />
                    <PartRow id="repay-interest" label={t('lpay.interestPart')} value={interestPart} max={owed.interest_owed} onChange={(v) => { setInterestPart(v); setError(null) }} />
                    <PartRow id="repay-principal" label={t('lpay.principalPart')} value={principalPart} max={owed.principal_owed} onChange={(v) => { setPrincipalPart(v); setError(null) }} />
                    <p className="mt-1 text-xs text-subtle-foreground">{t('lpay.splitByHandHint')}</p>
                  </>
                ) : (
                  <>
                    <BalanceRow editLabel={editLabel} label={t('lform.appliedFine')} value={fines} />
                    <BalanceRow editLabel={editLabel} label={t('lform.appliedInterest')} value={interest} />
                    <BalanceRow editLabel={editLabel} label={t('lform.appliedPrincipal')} value={principal} />
                  </>
                )}
                {serverError && !error && <p className="mt-1 text-xs font-medium text-danger">{serverError}</p>}
                <p className="mt-1 text-xs text-subtle-foreground">{t('lform.allocationNote')}</p>
                {p && p.later_payments > 0 && <p className="mt-1 text-xs font-medium text-warning">{t('lpay.laterResplit', { count: p.later_payments })}</p>}
              </div>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <Label htmlFor="repay-bill">{t('lform.billNo')}</Label>
                <Input id="repay-bill" maxLength={50} autoComplete="off" className="font-mono" value={billNo} onChange={(e) => setBillNo(e.target.value)} placeholder={t('lform.billNoPlaceholder')} />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="repay-notes">{t('lform.notesRef')}</Label>
                <Input id="repay-notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={t('lform.receiptPlaceholder')} />
              </div>
            </div>

            {error && (
              <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm font-medium text-danger">
                {error}
              </p>
            )}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={repay.isPending}>
                {t('common.cancel')}
              </Button>
              <Button type="submit" loading={repay.isPending} disabled={cents <= 0 || Boolean(dateError)}>
                {t('loans.recordRepayment')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <LedgerPageDialog loan={paging ? loan : null} onOpenChange={setPaging} />
      <CorrectBalanceDialog loan={correcting ? loan : null} field={correcting} date={date} onOpenChange={(o) => !o && setCorrecting(null)} />
    </>
  )
}

// One part of a split by hand: label, the amount owed for it, and its box
type PartProps = { id: string; label: string; value: string; max: number; onChange: (v: string) => void }
function PartRow({ id, label, value, max, onChange }: PartProps) {
  const { t } = useT()
  return (
    <div className="flex items-center justify-between gap-3 py-1 text-sm">
      <div className="grid">
        <Label htmlFor={id} className="font-normal text-muted-foreground">{label}</Label>
        <span className="text-[11px] text-subtle-foreground">{t('lform.maxAmountHint', { amount: formatCurrency(max) })}</span>
      </div>
      <div className="w-40">
        <RupeeInput id={id} value={value} onChange={onChange} max={max / 100} />
      </div>
    </div>
  )
}

// A module-level component, so a re-render (the preview refreshing) keeps the
// same row and its pencil button instead of remounting them mid-click
type RowProps = { label: string; value: number; tone?: boolean; onEdit?: () => void; editLabel: string }
function BalanceRow({ label, value, tone, onEdit, editLabel }: RowProps) {
  return (
    <div className="flex items-center justify-between py-1 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className="flex items-center gap-1">
        <span className={cn('tnum font-medium', tone && value > 0 && 'text-danger')}>{formatCurrency(value)}</span>
        {onEdit && (
          <span className="-my-1.5">
            <CorrectPencil label={`${editLabel}: ${label}`} onClick={onEdit} />
          </span>
        )}
      </span>
    </div>
  )
}
