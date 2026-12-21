import React, { useState } from 'react'
import { Text, View } from 'react-native'
import Ionicons from '@expo/vector-icons/Ionicons'
import { useT } from '../../i18n'
import { typeName } from '../../i18n/typeName'
import { spacing, type as typeScale, usePalette } from '../../theme'
import { useType } from '../../typography'
import { useSocietyInfo } from '../../api/hooks'
import { useAnnualReport, useArrearsReport, useMonthlyReport, type CategoryTotal, type ReportSummary } from '../../api/officer'
import { formatDate } from '../../lib/date'
import { formatCurrency } from '../../lib/money'
import { reportHtml, type ReportTable } from '../../lib/reportHtml'
import { sharePdf } from '../../lib/sharePdf'
import { Button, DetailRow, EmptyState, ErrorView, ListRow, ScalePressable, Screen, SectionTitle, SegmentedTabs, SkeletonCards, StaleBanner, useCardStyle, useToast } from '../../ui'

type Kind = 'monthly' | 'annual' | 'arrears'

// Reports (OFFICER-ROLES §6.11, reports.view): the office's monthly, annual
// and arrears reports as phone pages, from the same queries, plus Share PDF.
export default function OfficerReports(): React.ReactElement {
  const { t, monthsLong } = useT()
  const p = usePalette()
  const ty = useType()
  const card = useCardStyle()
  const toast = useToast()
  const society = useSocietyInfo()
  const now = new Date()
  const [kind, setKind] = useState<Kind>('monthly')
  const [year, setYear] = useState(now.getFullYear())
  const [month, setMonth] = useState(now.getMonth() + 1)
  const [sharing, setSharing] = useState(false)
  const monthly = useMonthlyReport(year, month)
  const annual = useAnnualReport(year)
  const arrears = useArrearsReport(kind === 'arrears')
  const q = kind === 'monthly' ? monthly : kind === 'annual' ? annual : arrears

  const atLatest = kind === 'monthly' ? year === now.getFullYear() && month === now.getMonth() + 1 : year === now.getFullYear()
  const step = (by: number): void => {
    if (kind === 'annual') { setYear(year + by); return }
    const d = new Date(year, month - 1 + by, 1)
    setYear(d.getFullYear())
    setMonth(d.getMonth() + 1)
  }
  const period = kind === 'monthly' ? `${monthsLong[month - 1]} ${year}` : String(year)

  const categoryRows = (rows: CategoryTotal[]): Array<[string, string]> => rows.map((r) => [typeName(r.name, t), formatCurrency(r.total)])
  const summaryTables = (s: ReportSummary): ReportTable[] => [
    { title: t('mob.offMoneyIn'), rows: categoryRows(s.income), total: [t('mob.offTotal'), formatCurrency(s.totals.income)] },
    { title: t('mob.offMoneyOut'), rows: categoryRows(s.expenses), total: [t('mob.offTotal'), formatCurrency(s.totals.expenses)] },
    { title: t('mob.offNet'), rows: [[t('mob.offNet'), formatCurrency(s.totals.net)]] }
  ]
  const tables = (): ReportTable[] => {
    if (kind === 'monthly' && monthly.data) return summaryTables(monthly.data)
    if (kind === 'annual' && annual.data) {
      const pos = annual.data.position
      return [...summaryTables(annual.data), {
        title: t('mob.offPosition'),
        rows: [
          [t('mob.offPosMembers'), String(pos.members)],
          [t('mob.offCashTotal'), formatCurrency(pos.walletBalance)],
          [t('mob.offFdTotal', { n: pos.fdCount }), formatCurrency(pos.fdPrincipal)],
          [t('mob.offPosLoans', { n: pos.activeLoans }), formatCurrency(pos.loansOutstanding)]
        ]
      }]
    }
    if (kind === 'arrears' && arrears.data) {
      const a = arrears.data
      return [
        { title: t('mob.offOverdueLoans', { n: a.overdueLoans.length }), rows: a.overdueLoans.map((l) => [`${l.member_name} (${l.society_id})`, formatCurrency(l.principal_owed + l.interest_owed + l.fines_owed)]) },
        ...(a.membersWithoutFee ? [{ title: t('mob.offWithoutFee', { n: a.membersWithoutFee.length }), rows: a.membersWithoutFee.map((m): [string, string] => [m.full_name, m.society_id]) }] : []),
        { title: t('mob.offFdMaturing'), rows: a.fdsMaturing.map((f): [string, string] => [`${f.bank_name} ${f.fd_number} · ${formatDate(f.maturity_date)}`, formatCurrency(f.principal)]) }
      ]
    }
    return []
  }
  const title = kind === 'monthly' ? t('mob.offReportMonthly') : kind === 'annual' ? t('mob.offReportAnnual') : t('mob.offReportArrears')

  const share = async (): Promise<void> => {
    setSharing(true)
    try {
      await sharePdf(reportHtml({
        society: society.data?.society_name ?? '',
        title,
        subtitle: kind === 'arrears' ? formatDate(new Date().toISOString().slice(0, 10)) : period,
        tables: tables(),
        footer: t('mob.offPdfFooter', { date: formatDate(new Date().toISOString().slice(0, 10)) })
      }), title)
    } catch {
      toast.show('error', t('mob.offShareFailed'))
    } finally { setSharing(false) }
  }

  const section = (heading: string, rows: Array<[string, string]>, total?: [string, string]): React.ReactElement => (
    <>
      <SectionTitle title={heading} />
      <View style={[card, { paddingHorizontal: spacing.lg }]}>
        {rows.length === 0 && !total ? <DetailRow first label={t('mob.offNothing')} value="—" /> : null}
        {rows.map(([a, b], i) => <DetailRow key={`${a}-${i}`} first={i === 0} label={a} value={b} />)}
        {total ? <DetailRow first={rows.length === 0} label={total[0]} value={total[1]} /> : null}
      </View>
    </>
  )

  return (
    <Screen refreshing={q.isRefetching} onRefresh={() => q.refetch()}>
      <SegmentedTabs<Kind>
        options={[
          { value: 'monthly', label: t('mob.offReportMonthShort') },
          { value: 'annual', label: t('mob.offReportYearShort') },
          { value: 'arrears', label: t('mob.offReportArrearsShort') }
        ]}
        value={kind}
        onChange={setKind}
      />
      {kind !== 'arrears' ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: spacing.md }}>
          <ScalePressable accessibilityRole="button" accessibilityLabel={t('mob.offEarlier')} onPress={() => step(-1)} style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="chevron-back" size={24} color={p.text} />
          </ScalePressable>
          <Text accessibilityRole="header" style={{ color: p.text, fontSize: typeScale.body, fontFamily: ty.family.semibold, lineHeight: ty.lh(typeScale.body) }}>{period}</Text>
          <ScalePressable accessibilityRole="button" accessibilityLabel={t('mob.offLater')} accessibilityState={{ disabled: atLatest }} disabled={atLatest} onPress={() => step(1)} style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center', opacity: atLatest ? 0.3 : 1 }}>
            <Ionicons name="chevron-forward" size={24} color={p.text} />
          </ScalePressable>
        </View>
      ) : null}

      {q.isPending ? <SkeletonCards cards={3} /> : q.isError && !q.data ? <ErrorView onRetry={() => q.refetch()} /> : (
        <>
          {q.isError && <StaleBanner />}
          {kind !== 'arrears' && (kind === 'monthly' ? monthly.data : annual.data) ? (() => {
            const s = (kind === 'monthly' ? monthly.data : annual.data)!
            return (
              <>
                {section(t('mob.offMoneyIn'), categoryRows(s.income), [t('mob.offTotal'), formatCurrency(s.totals.income)])}
                {section(t('mob.offMoneyOut'), categoryRows(s.expenses), [t('mob.offTotal'), formatCurrency(s.totals.expenses)])}
                <View style={[card, { paddingHorizontal: spacing.lg, marginTop: spacing.md }]}>
                  <DetailRow first icon={s.totals.net >= 0 ? 'trending-up-outline' : 'trending-down-outline'} label={t('mob.offNet')} value={formatCurrency(s.totals.net)} />
                </View>
                {kind === 'annual' && annual.data ? section(t('mob.offPosition'), tables()[3]?.rows ?? []) : null}
              </>
            )
          })() : null}
          {kind === 'arrears' && arrears.data ? (
            <>
              <SectionTitle title={t('mob.offOverdueLoans', { n: arrears.data.overdueLoans.length })} />
              <View style={[card, { paddingHorizontal: spacing.lg }]}>
                {arrears.data.overdueLoans.length === 0 ? <EmptyState icon="checkmark-circle-outline" text={t('mob.offNoOverdue')} /> : null}
                {arrears.data.overdueLoans.map((l, i) => (
                  <ListRow key={l.id} first={i === 0} icon="alert-circle-outline" iconTone="danger" label={l.member_name} sublabel={l.phone ? `${l.society_id} · ${l.phone}` : l.society_id} value={formatCurrency(l.principal_owed + l.interest_owed + l.fines_owed)} />
                ))}
              </View>
              {arrears.data.membersWithoutFee ? (
                <>
                  <SectionTitle title={t('mob.offWithoutFee', { n: arrears.data.membersWithoutFee.length })} />
                  <View style={[card, { paddingHorizontal: spacing.lg }]}>
                    {arrears.data.membersWithoutFee.length === 0 ? <DetailRow first label={t('mob.offNothing')} value="—" /> : null}
                    {arrears.data.membersWithoutFee.map((m, i) => (
                      <ListRow key={m.id} first={i === 0} icon="person-outline" iconTone="warning" label={m.full_name} sublabel={m.phone ? `${m.society_id} · ${m.phone}` : m.society_id} />
                    ))}
                  </View>
                </>
              ) : null}
            </>
          ) : null}
          <View style={{ marginTop: spacing.xl }}>
            <Button label={t('mob.offSharePdf')} icon="share-outline" variant="secondary" loading={sharing} onPress={() => { void share() }} />
          </View>
        </>
      )}
    </Screen>
  )
}
