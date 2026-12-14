import { useEffect, useState } from 'react'
import { Link, useNavigate } from '@tanstack/react-router'
import { AlertTriangle, Archive, ArrowLeft, CirclePlus, HandCoins, PencilLine, Printer, ShieldCheck, Trash2, Undo2 } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { EmptyState } from '@/components/EmptyState'
import { PrintPreview } from '@/components/PrintPreview'
import { StatCard } from '@/components/StatCard'
import { StatusPill } from '@/components/StatusPill'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useSettings } from '@/features/settings/queries'
import { errorMessage, isApiError } from '@/lib/api/errors'
import { formatCurrency } from '@/lib/format/currency'
import { formatDate } from '@/lib/format/dates'
import { useT } from '@/lib/i18n'
import { CorrectBalanceDialog, CorrectPencil, type CorrectField } from './components/CorrectBalanceDialog'
import { LedgerPageButton, LedgerPageDialog } from './components/LedgerPageDialog'
import { RepayLoanDialog } from './components/RepayLoanDialog'
import { TopUpLoanDialog } from './components/TopUpLoanDialog'
import { useDeleteLoan, useLoan, useUndoAdjustment, useUndoPayment, useUndoTopup } from './queries'
import { loanPaymentReceiptHtml, loanStatementHtml, loanTopupVoucherHtml } from './receipts'
import { balanceOf, isOpen, loanHistory, type LoanAdjustment, type LoanPayment, type LoanTopup } from './types'
import { memberLabel } from '@/lib/members'

// `topup` (cents) opens the top-up window with that amount: a member's request
// to increase the loan, or a second loan turned into a top-up.
export function LoanPage({ loanId, topup }: { loanId: number; topup?: number }) {
  const { t, lang } = useT()
  const navigate = useNavigate()
  const settings = useSettings()
  const loan = useLoan(loanId)
  const remove = useDeleteLoan()
  const undo = useUndoPayment(loanId)
  const [undoing, setUndoing] = useState<LoanPayment | null>(null)
  const undoCorrection = useUndoAdjustment(loanId)
  const [correcting, setCorrecting] = useState<CorrectField | null>(null)
  const [uncorrecting, setUncorrecting] = useState<LoanAdjustment | null>(null)
  const [repaying, setRepaying] = useState(false)
  const [toppingUp, setToppingUp] = useState<number | null>(null)
  const [untopping, setUntopping] = useState<LoanTopup | null>(null)
  const [voucherId, setVoucherId] = useState<number | null>(null)
  const undoTopup = useUndoTopup(loanId)
  const [paging, setPaging] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [preview, setPreview] = useState<{ title: string; html: string } | null>(null)
  const societyName = settings.data?.society_name || 'eSamithi'

  useEffect(() => {
    if (topup === undefined) return
    setToppingUp(topup)
    void navigate({ to: '/loans/$loanId', params: { loanId }, search: {}, replace: true })
  }, [topup]) // eslint-disable-line react-hooks/exhaustive-deps

  const backLink = (
    <Button asChild variant="link" size="sm" className="mb-3 h-auto px-0 text-muted-foreground">
      <Link to="/loans" search={{ q: undefined, sort: undefined, dir: undefined }}>
        <ArrowLeft /> {t('nav.loans')}
      </Link>
    </Button>
  )

  if (loan.isPending) {
    return (
      <>
        {backLink}
        <div className="grid gap-6">
          <Skeleton className="h-9 w-72" />
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-28 w-full" />
            ))}
          </div>
          <Skeleton className="h-56 w-full" />
        </div>
      </>
    )
  }
  if (loan.isError || !loan.data) {
    const notFound = isApiError(loan.error) && loan.error.status === 404
    return (
      <>
        {backLink}
        <EmptyState icon={<AlertTriangle />} title={notFound ? t('lform.loadFailed') : t('common.somethingWrong')} description={notFound ? undefined : errorMessage(loan.error)} action={<Button onClick={() => void loan.refetch()}>{t('common.tryAgain')}</Button>} />
      </>
    )
  }

  const l = loan.data
  const totalOwed = balanceOf(l)
  const canCorrect = l.status !== 'Defaulted'
  const corrections = l.adjustments ?? []
  const topups = l.topups ?? []
  const voucher = topups.find((u) => u.id === voucherId)
  // "Rs. 4,000.00 → Rs. 2,000.00", or a dash when that figure was left alone
  const change = (from: number | null, to: number | null) =>
    to == null ? <span className="text-muted-foreground">—</span> : (
      <span className="whitespace-nowrap">
        <span className="text-muted-foreground line-through">{formatCurrency(from ?? 0)}</span> → <span className="font-medium">{formatCurrency(to)}</span>
      </span>
    )
  const printPayment = (p: LoanPayment) => setPreview({ title: t('ledger.printReceipt'), html: loanPaymentReceiptHtml(l, p, societyName) })
  const printStatement = () => setPreview({ title: t('lform.printStatement'), html: loanStatementHtml(l, societyName) })

  return (
    <>
      {backLink}

      <header className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="flex flex-wrap items-center gap-2 text-2xl font-semibold tracking-tight">
            {memberLabel({ full_name: l.member_name }, t('members.unnamed'))}
            {Number(l.is_migrated) === 1 && (
              <Badge variant="neutral" className="gap-1" title={t('loans.migratedHint')}>
                <Archive /> {t('loans.migrated')}
              </Badge>
            )}
            <StatusPill value={l.status} />
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {l.member_society_id && <span className="tnum font-medium text-foreground">{l.member_society_id}</span>}
            {l.member_society_id && l.member_nic ? ' · ' : ''}
            <span className="tnum">{l.member_nic || '—'}</span> · {t('lform.issuedShort')} <span className="tnum">{formatDate(l.date_issued, lang)}</span>
            {l.purpose ? ` · ${l.purpose}` : ''}
            {l.notes ? ` · ${t('lform.notesLabel')}: ${l.notes}` : ''}
          </p>
          <div className="mt-2">
            <LedgerPageButton page={l.ledger_page} onClick={() => setPaging(true)} />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" onClick={printStatement}>
            <Printer /> {t('lform.printStatement')}
          </Button>
          {isOpen(l) && (
            <Button variant="secondary" onClick={() => setToppingUp(0)}>
              <CirclePlus /> {t('ltop.button')}
            </Button>
          )}
          {isOpen(l) && (
            <Button onClick={() => setRepaying(true)}>
              <HandCoins /> {t('loans.recordRepayment')}
            </Button>
          )}
          <Button variant="ghost" className="text-danger hover:bg-danger-soft hover:text-danger" aria-label={t('loans.deletePermanently')} onClick={() => setDeleting(true)}>
            <Trash2 />
          </Button>
        </div>
      </header>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard index={0} label={topups.length ? t('ltop.totalLent') : t('lform.originalPrincipalShort')} value={formatCurrency(l.principal_amount)} tone="neutral" hint={topups.length ? t('ltop.firstPlus', { first: formatCurrency(l.first_amount ?? l.principal_amount), count: topups.length }) : undefined} />
        <StatCard index={1} label={t('lform.remainingPrincipal')} value={formatCurrency(l.principal_owed)} tone="brand" />
        <StatCard
          index={2}
          label={t('lform.outstandingInterest')}
          value={formatCurrency(l.interest_owed)}
          tone={l.interest_owed > 0 ? 'danger' : 'neutral'}
          action={canCorrect ? <CorrectPencil label={`${t('lcor.edit')}: ${t('lform.outstandingInterest')}`} onClick={() => setCorrecting('interest')} /> : undefined}
        />
        <StatCard
          index={3}
          label={t('lform.outstandingFine')}
          value={formatCurrency(l.fines_owed)}
          tone={l.fines_owed > 0 ? 'danger' : 'neutral'}
          action={canCorrect ? <CorrectPencil label={`${t('lcor.edit')}: ${t('lform.outstandingFine')}`} onClick={() => setCorrecting('fines')} /> : undefined}
        />
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 *:min-w-0 lg:grid-cols-[1fr_2.3fr]">
        <Card className="gap-3">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm">
              <ShieldCheck className="size-4 text-primary" /> {t('lform.guarantorsCount', { count: l.guarantors.length })}
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-2">
            {l.guarantors.length === 0 ? (
              <p className="text-sm text-muted-foreground italic">
                {t('lform.noGuarantors')}
                {Number(l.is_migrated) === 1 ? t('lform.migratedSuffix') : ''}
              </p>
            ) : (
              l.guarantors.map((g) => (
                <div key={g.id} className="rounded-lg border border-border bg-muted/40 px-4 py-2.5">
                  <div className="font-medium">{memberLabel(g, t('members.unnamed'))}</div>
                  <div className="tnum text-xs text-muted-foreground">
                    {g.nic || '—'}
                    {g.phone ? ` · ${g.phone}` : ''}
                  </div>
                </div>
              ))
            )}
            <div className="mt-1 flex items-center justify-between border-t border-border pt-3 text-sm">
              <span className="font-semibold">{t('lform.totalOutstanding')}</span>
              <span className="tnum text-lg font-bold text-danger">{formatCurrency(totalOwed)}</span>
            </div>
          </CardContent>
        </Card>

        <Card className="gap-3">
          <CardHeader>
            <CardTitle className="text-sm">{topups.length ? t('ltop.history', { count: l.payments.length + topups.length }) : t('lform.repaymentHistory', { count: l.payments.length })}</CardTitle>
          </CardHeader>
          <CardContent className="px-0">
            {l.payments.length === 0 && topups.length === 0 ? (
              <p className="px-5 text-sm text-muted-foreground italic">{t('lform.noRepayments')}</p>
            ) : (
              <div className="max-h-96 overflow-y-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t('common.date')}</TableHead>
                      <TableHead>{t('lform.billNo')}</TableHead>
                      <TableHead className="text-right">{t('lform.fine')}</TableHead>
                      <TableHead className="text-right">{t('reports.interest')}</TableHead>
                      <TableHead className="text-right">{t('reports.principal')}</TableHead>
                      <TableHead className="text-right">{t('common.total')}</TableHead>
                      <TableHead className="text-center">{t('lform.receipt')}</TableHead>
                      <TableHead className="w-10"><span className="sr-only">{t('lpay.undo')}</span></TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {loanHistory(l.payments, topups).map((row) => {
                      if (row.kind === 'topup') {
                        const u = row.topup
                        return (
                          <TableRow key={`t${u.id}`} className="bg-accent/50" data-testid="topup-row">
                            <TableCell className="tnum whitespace-nowrap">{formatDate(u.date, lang)}</TableCell>
                            <TableCell className="font-mono text-[13px]">{u.reference || <span className="text-muted-foreground">—</span>}</TableCell>
                            <TableCell colSpan={3} className="whitespace-normal">
                              <Badge variant="info">{t('ltop.topup')}</Badge>
                              <div className="mt-1 text-xs text-muted-foreground" title={u.created_by_name ?? undefined}>
                                {t('ltop.rowDetail', { settled: formatCurrency(u.arrears_interest + u.arrears_fines), cash: formatCurrency(u.cash_paid) })}
                              </div>
                              {u.notes && <div className="text-xs text-muted-foreground">{u.notes}</div>}
                            </TableCell>
                            <TableCell className="tnum text-right font-semibold whitespace-nowrap">+ {formatCurrency(u.amount)}</TableCell>
                            <TableCell className="text-center">
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <Button variant="ghost" size="icon-sm" aria-label={`${t('ltop.printVoucher')}: ${formatDate(u.date, lang)}`} onClick={() => setVoucherId(u.id)}>
                                    <Printer />
                                  </Button>
                                </TooltipTrigger>
                                <TooltipContent>{t('ltop.printVoucher')}</TooltipContent>
                              </Tooltip>
                            </TableCell>
                            <TableCell className="text-center">
                              {canCorrect && (
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <Button variant="ghost" size="icon-sm" className="text-danger hover:bg-danger-soft hover:text-danger" aria-label={`${t('ltop.undo')}: ${formatDate(u.date, lang)}`} onClick={() => setUntopping(u)}>
                                      <Undo2 />
                                    </Button>
                                  </TooltipTrigger>
                                  <TooltipContent>{t('ltop.undo')}</TooltipContent>
                                </Tooltip>
                              )}
                            </TableCell>
                          </TableRow>
                        )
                      }
                      const p = row.payment
                      return (
                        <TableRow key={p.id}>
                          <TableCell className="tnum whitespace-nowrap">
                            {formatDate(p.date, lang)}
                            {p.chosen_principal != null && <div className="text-[11px] font-medium text-muted-foreground">{t('lpay.byHandMark')}</div>}
                            {p.settles_topup_id != null && <div className="text-[11px] font-medium text-muted-foreground">{t('ltop.settledMark')}</div>}
                          </TableCell>
                          <TableCell className="font-mono text-[13px]">{p.bill_no || <span className="text-muted-foreground">—</span>}</TableCell>
                          <TableCell className="tnum text-right whitespace-nowrap">{formatCurrency(p.fines_paid)}</TableCell>
                          <TableCell className="tnum text-right whitespace-nowrap">{formatCurrency(p.interest_paid)}</TableCell>
                          <TableCell className="tnum text-right whitespace-nowrap">{formatCurrency(p.principal_paid)}</TableCell>
                          <TableCell className="tnum text-right font-semibold whitespace-nowrap">{formatCurrency(p.fines_paid + p.interest_paid + p.principal_paid)}</TableCell>
                          <TableCell className="text-center">
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <Button variant="ghost" size="icon-sm" aria-label={t('ledger.printReceipt')} onClick={() => printPayment(p)}>
                                  <Printer />
                                </Button>
                              </TooltipTrigger>
                              <TooltipContent>{t('ledger.printReceipt')}</TooltipContent>
                            </Tooltip>
                          </TableCell>
                          <TableCell className="text-center">
                            {Number(p.in_opening) === 1 ? (
                              <span className="sr-only">{t('lpay.inStartingFigures')}</span>
                            ) : p.settles_topup_id != null ? null : (
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <Button variant="ghost" size="icon-sm" className="text-danger hover:bg-danger-soft hover:text-danger" aria-label={`${t('lpay.undo')}: ${formatDate(p.date, lang)}`} onClick={() => setUndoing(p)}>
                                    <Undo2 />
                                  </Button>
                                </TooltipTrigger>
                                <TooltipContent>{t('lpay.undo')}</TooltipContent>
                              </Tooltip>
                            )}
                          </TableCell>
                        </TableRow>
                      )
                    })}
                  </TableBody>
                </Table>
              </div>
            )}
            {l.opening_charge_date && (
              <p className="mt-3 border-t border-border px-5 pt-3 text-xs text-muted-foreground" data-testid="starting-figures">
                {t('lpay.startingFigures', {
                  date: formatDate(l.opening_charge_date, lang),
                  principal: formatCurrency(l.opening_principal ?? 0),
                  interest: formatCurrency(l.opening_interest ?? 0),
                  fine: formatCurrency(l.opening_fines ?? 0)
                })}
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      {corrections.length > 0 && (
        <Card className="mt-4 gap-3" data-testid="corrections">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm">
              <PencilLine className="size-4 text-primary" /> {t('lcor.history', { count: corrections.length })}
            </CardTitle>
          </CardHeader>
          <CardContent className="px-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('lcor.asOn')}</TableHead>
                  <TableHead>{t('reports.interest')}</TableHead>
                  <TableHead>{t('lform.fine')}</TableHead>
                  <TableHead>{t('lcor.reason')}</TableHead>
                  <TableHead>{t('lcor.by')}</TableHead>
                  <TableHead className="w-10"><span className="sr-only">{t('lcor.undo')}</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {corrections.map((a) => (
                  <TableRow key={a.id}>
                    <TableCell className="tnum whitespace-nowrap">{formatDate(a.date, lang)}</TableCell>
                    <TableCell className="tnum">{change(a.interest_from, a.interest_to)}</TableCell>
                    <TableCell className="tnum">{change(a.fines_from, a.fines_to)}</TableCell>
                    <TableCell className="max-w-72 text-sm whitespace-normal">{a.reason}</TableCell>
                    <TableCell className="text-sm whitespace-nowrap">
                      {a.created_by_name || '—'}
                      <div className="tnum text-xs text-muted-foreground">{formatDate(String(a.created_at).slice(0, 10), lang)}</div>
                    </TableCell>
                    <TableCell className="text-center">
                      {canCorrect && (
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Button variant="ghost" size="icon-sm" className="text-danger hover:bg-danger-soft hover:text-danger" aria-label={`${t('lcor.undo')}: ${formatDate(a.date, lang)}`} onClick={() => setUncorrecting(a)}>
                              <Undo2 />
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent>{t('lcor.undo')}</TooltipContent>
                        </Tooltip>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      <CorrectBalanceDialog loan={correcting ? l : null} field={correcting} onOpenChange={(o) => !o && setCorrecting(null)} />
      <ConfirmDialog
        open={uncorrecting !== null}
        onOpenChange={(o) => !o && setUncorrecting(null)}
        danger
        title={t('lcor.undoTitle')}
        description={uncorrecting ? t('lcor.undoMsg', { date: formatDate(uncorrecting.date, lang) }) : ''}
        confirmLabel={t('lcor.undo')}
        busy={undoCorrection.isPending}
        onConfirm={async () => {
          if (!uncorrecting) return
          try {
            await undoCorrection.mutateAsync(uncorrecting.id)
            toast.success(t('lcor.undone'))
          } catch (e) {
            toast.error(errorMessage(e))
          }
          setUncorrecting(null)
        }}
      />
      <RepayLoanDialog loan={repaying ? l : null} onOpenChange={(o) => !o && setRepaying(false)} onRepaid={(r) => { if (r.allocation) void loan.refetch() }} />
      <ConfirmDialog
        open={undoing !== null}
        onOpenChange={(o) => !o && setUndoing(null)}
        danger
        title={t('lpay.undoTitle')}
        description={undoing ? t('lpay.undoMsg', { amount: formatCurrency(undoing.amount ?? undoing.fines_paid + undoing.interest_paid + undoing.principal_paid), date: formatDate(undoing.date, lang) }) : ''}
        confirmLabel={t('lpay.undo')}
        busy={undo.isPending}
        onConfirm={async () => {
          if (!undoing) return
          try {
            await undo.mutateAsync(undoing.id)
            toast.success(t('lpay.undone'))
            setUndoing(null)
          } catch (e) {
            toast.error(errorMessage(e))
            setUndoing(null)
          }
        }}
      />
      <TopUpLoanDialog
        loan={toppingUp !== null && isOpen(l) ? l : null}
        initialCents={toppingUp ?? 0}
        onOpenChange={(o) => !o && setToppingUp(null)}
        onDone={(r) => toast.success(t('ltop.done', { amount: formatCurrency(r.cash_paid) }), { duration: 10_000, action: { label: t('ltop.printVoucher'), onClick: () => setVoucherId(r.id) } })}
      />
      <LedgerPageDialog loan={paging ? l : null} onOpenChange={setPaging} />
      <ConfirmDialog
        open={untopping !== null}
        onOpenChange={(o) => !o && setUntopping(null)}
        danger
        title={t('ltop.undoTitle')}
        description={untopping ? t('ltop.undoMsg', { amount: formatCurrency(untopping.amount), date: formatDate(untopping.date, lang), cash: formatCurrency(untopping.cash_paid) }) : ''}
        confirmLabel={t('ltop.undo')}
        busy={undoTopup.isPending}
        onConfirm={async () => {
          if (!untopping) return
          try {
            await undoTopup.mutateAsync(untopping.id)
            toast.success(t('ltop.undone'))
          } catch (e) {
            toast.error(errorMessage(e))
          }
          setUntopping(null)
        }}
      />
      <PrintPreview open={Boolean(voucher)} onOpenChange={(o) => !o && setVoucherId(null)} title={t('ltop.voucherTitle')} html={voucher ? loanTopupVoucherHtml(l, voucher, societyName) : null} />
      <PrintPreview open={preview !== null} onOpenChange={(o) => !o && setPreview(null)} title={preview?.title ?? ''} html={preview?.html ?? null} />
      <ConfirmDialog
        open={deleting}
        onOpenChange={setDeleting}
        danger
        title={t('loans.deleteTitle')}
        description={
          <>
            {t('loans.deleteMsg', { name: l.member_name ?? '' })} {Number(l.is_migrated) === 1 ? t('loans.deleteMsgMigrated') : t('loans.deleteMsgNormal')}
          </>
        }
        typeToConfirm={l.member_society_id ?? undefined}
        confirmLabel={t('loans.deletePermanently')}
        busy={remove.isPending}
        onConfirm={async () => {
          try {
            await remove.mutateAsync(l.id)
            toast.success(t('loans.deleted'))
            void navigate({ to: '/loans', search: { q: undefined, sort: undefined, dir: undefined } })
          } catch (e) {
            toast.error(errorMessage(e, t('loans.deleteFailed')))
          }
        }}
      />
    </>
  )
}
