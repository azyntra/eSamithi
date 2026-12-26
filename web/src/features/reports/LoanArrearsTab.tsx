import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { AlertTriangle, FileDown, Info, Printer } from 'lucide-react'
import { toast } from 'sonner'
import { EmptyState } from '@/components/EmptyState'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/native-select'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { errorMessage } from '@/lib/api/errors'
import { downloadCsv, toCsv } from '@/lib/format/csv'
import { formatCurrency, formatRupees } from '@/lib/format/currency'
import { formatDate, todayIso } from '@/lib/format/dates'
import { useT } from '@/lib/i18n'
import { memberLabel } from '@/lib/members'
import { arrearsCsvRows, arrearsOf, arrearsSection, lastAsOf, MONTH_CHOICES, validAsOf } from './loanArrears'
import { buildReportHtml } from './print'
import { useLoanArrearsReport } from './queries'

interface Props {
  society: { societyName: string; address: string | null; phone: string | null }
  onPreview: (p: { title: string; html: string }) => void
}

// Reports → Arrears → Behind by months: the list officers take to the meeting.
export function LoanArrearsTab({ society, onPreview }: Props) {
  const { t, lang } = useT()
  const [months, setMonths] = useState(3)
  const [asOf, setAsOf] = useState(todayIso)
  const [phone, setPhone] = useState(false)
  const [guarantors, setGuarantors] = useState(false)
  const dateOk = validAsOf(asOf)
  const report = useLoanArrearsReport(months, dateOk ? asOf : '')
  const data = dateOk ? report.data : undefined
  const loans = data?.loans ?? []
  const title = t('larr.title', { n: months })
  const total = (pick: (l: (typeof loans)[number]) => number) => formatCurrency(loans.reduce((s, l) => s + pick(l), 0))

  const print = () => {
    if (!data) return
    onPreview({
      title,
      html: buildReportHtml({ ...society, title, landscape: true, period: t('larr.asOfPrint', { date: formatDate(data.as_of, lang) }), sections: [arrearsSection(data, { phone, guarantors }, t, lang)] })
    })
  }

  const exportCsv = () => {
    if (!data) return
    downloadCsv(
      `loan-arrears-over-${data.months}-months-${data.as_of}.csv`,
      toCsv(
        [t('reports.societyId'), t('common.name'), t('common.phone'), t('lpg.label'), t('larr.months'), t('larr.since'), t('larr.partCsv'), t('larr.lastPaid'), t('larr.interest'), t('reports.fines'), t('larr.arrears'), t('larr.balance'), t('loans.guarantors')],
        arrearsCsvRows(data, t('members.unnamed'))
      )
    )
    toast.success(t('ledger.exported', { count: loans.length }))
  }

  return (
    <div className="grid gap-4">
      <Card className="flex-row flex-wrap items-end gap-x-6 gap-y-3 px-4 py-3">
        <label className="grid justify-items-start gap-1 text-sm font-medium">
          {t('larr.moreThan')}
          <NativeSelect className="w-auto min-w-36" value={months} onChange={(e) => setMonths(Number(e.target.value))}>
            {MONTH_CHOICES.map((n) => (
              <option key={n} value={n}>
                {n === 1 ? t('larr.oneMonth') : t('larr.monthsOption', { n })}
              </option>
            ))}
          </NativeSelect>
        </label>
        <label className="grid justify-items-start gap-1 text-sm font-medium">
          {t('larr.asOf')}
          <Input type="date" className="w-auto" min={todayIso()} max={lastAsOf()} value={asOf} onChange={(e) => setAsOf(e.target.value)} aria-invalid={!dateOk || undefined} aria-describedby="larr-date-hint" />
        </label>
        <div className="grid gap-1.5 text-sm">
          <label className="flex items-center gap-2">
            <input type="checkbox" className="size-4 accent-primary" checked={phone} onChange={(e) => setPhone(e.target.checked)} /> {t('larr.showPhone')}
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" className="size-4 accent-primary" checked={guarantors} onChange={(e) => setGuarantors(e.target.checked)} /> {t('larr.showGuarantors')}
          </label>
        </div>
        <div className="ml-auto flex flex-wrap gap-2">
          <Button variant="secondary" onClick={exportCsv} disabled={!loans.length}>
            <FileDown /> {t('ledger.exportCsv')}
          </Button>
          <Button onClick={print} disabled={!loans.length}>
            <Printer /> {t('reports.print')}
          </Button>
        </div>
        <p id="larr-date-hint" className={`w-full text-xs ${dateOk ? 'text-muted-foreground' : 'text-danger'}`}>
          {dateOk ? t('larr.asOfHint') : t('larr.dateInvalid')}
        </p>
      </Card>

      {data?.last_payment_entered && (
        <div role="status" className="flex items-start gap-3 rounded-xl border border-border bg-info-soft px-4 py-3 text-sm">
          <Info className="mt-0.5 size-4 shrink-0 text-info" aria-hidden />
          {t('larr.entered', { date: formatDate(data.last_payment_entered, lang) })}
        </div>
      )}

      {report.isError && dateOk ? (
        <EmptyState icon={<AlertTriangle />} title={t('reports.loadFailed')} description={errorMessage(report.error)} action={<Button onClick={() => void report.refetch()}>{t('common.tryAgain')}</Button>} />
      ) : !dateOk ? null : !data ? (
        <Skeleton className="h-64 w-full" />
      ) : (
        <Card className="gap-0 overflow-hidden py-0">
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border px-4 py-3">
            <h2 className="text-sm font-semibold">{title}</h2>
            <span className="tnum text-sm text-muted-foreground">
              {t('larr.summary', { count: loans.length, total: data.open_loans })} · {t('larr.owed')}: <strong className="text-danger">{total(arrearsOf)}</strong>
            </span>
          </div>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('reports.member')}</TableHead>
                <TableHead>{t('lpg.label')}</TableHead>
                <TableHead className="text-right">{t('larr.months')}</TableHead>
                <TableHead>{t('larr.since')}</TableHead>
                <TableHead>{t('larr.lastPaid')}</TableHead>
                <TableHead className="text-right">{t('larr.interest')}</TableHead>
                <TableHead className="text-right">{t('reports.fines')}</TableHead>
                <TableHead className="text-right">{t('larr.arrears')}</TableHead>
                <TableHead className="text-right">{t('larr.balance')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loans.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={9} className="py-6 text-center text-muted-foreground">
                    {t('larr.none', { n: months })}
                  </TableCell>
                </TableRow>
              ) : (
                loans.map((l) => (
                  <TableRow key={l.id}>
                    <TableCell>
                      <Link to="/loans/$loanId" params={{ loanId: l.id }} className="font-medium hover:text-primary hover:underline">
                        {memberLabel({ full_name: l.member_name }, t('members.unnamed'))}
                      </Link>
                      <div className="tnum text-[11px] text-muted-foreground">
                        {[l.society_id, l.phone].filter(Boolean).join(' · ')}
                      </div>
                    </TableCell>
                    <TableCell className="tnum font-semibold">{l.ledger_page || '—'}</TableCell>
                    <TableCell className="tnum text-right font-bold">{l.months_unpaid}</TableCell>
                    <TableCell className="tnum whitespace-nowrap">
                      {formatDate(l.unpaid_since, lang)}
                      {l.oldest_part != null && <div className="max-w-28 text-[11px] whitespace-normal text-muted-foreground">{t('larr.part', { amount: formatRupees(l.oldest_part) })}</div>}
                    </TableCell>
                    <TableCell className="tnum whitespace-nowrap">{l.last_payment_date ? formatDate(l.last_payment_date, lang) : '—'}</TableCell>
                    <TableCell className="tnum text-right whitespace-nowrap">{formatCurrency(l.interest_owed)}</TableCell>
                    <TableCell className="tnum text-right whitespace-nowrap">{formatCurrency(l.fines_owed)}</TableCell>
                    <TableCell className="tnum text-right whitespace-nowrap font-bold text-danger">{formatCurrency(arrearsOf(l))}</TableCell>
                    <TableCell className="tnum text-right whitespace-nowrap">{formatCurrency(l.principal_owed)}</TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
            {loans.length > 0 && (
              <TableFooter>
                <TableRow>
                  <TableCell colSpan={5} className="font-semibold">
                    {t('common.total')}
                  </TableCell>
                  <TableCell className="tnum text-right whitespace-nowrap">{total((l) => l.interest_owed)}</TableCell>
                  <TableCell className="tnum text-right whitespace-nowrap">{total((l) => l.fines_owed)}</TableCell>
                  <TableCell className="tnum text-right whitespace-nowrap font-bold text-danger">{total(arrearsOf)}</TableCell>
                  <TableCell className="tnum text-right whitespace-nowrap">{total((l) => l.principal_owed)}</TableCell>
                </TableRow>
              </TableFooter>
            )}
          </Table>
          <p className="border-t border-border px-4 py-3 text-xs text-muted-foreground">
            {t('larr.rule')} {loans.some((l) => !l.last_payment_date) && t('larr.noPayment')} {data.defaulted_loans > 0 && t('larr.defaulted', { n: data.defaulted_loans })}
          </p>
        </Card>
      )}
    </div>
  )
}
