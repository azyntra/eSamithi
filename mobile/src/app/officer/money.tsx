import React from 'react'
import { Text, View } from 'react-native'
import { useRouter } from 'expo-router'
import { useT } from '../../i18n'
import { radius, spacing, type as typeScale, usePalette } from '../../theme'
import { interFamily, useType } from '../../typography'
import { useSocietyMoney, type MonthFigures } from '../../api/officer'
import { useProfile } from '../../api/hooks'
import { formatDate } from '../../lib/date'
import { formatCurrency } from '../../lib/money'
import { DetailRow, ErrorView, ListRow, Screen, SectionTitle, SkeletonCards, StaleBanner, useCardStyle } from '../../ui'

// Society money (OFFICER-ROLES §6.7, money.view): read-only, and the same
// numbers as the office dashboard, from the same queries.
export default function SocietyMoneyScreen(): React.ReactElement {
  const { t, monthsShort } = useT()
  const p = usePalette()
  const ty = useType()
  const card = useCardStyle()
  const router = useRouter()
  const money = useSocietyMoney()
  const perms = new Set(useProfile().data?.officer_permissions ?? [])

  if (money.isPending) return <Screen><SkeletonCards cards={3} /></Screen>
  if (money.isError && !money.data) {
    return (
      <Screen refreshing={money.isRefetching} onRefresh={() => money.refetch()}>
        <ErrorView onRetry={() => money.refetch()} />
      </Screen>
    )
  }
  const d = money.data!
  const top = Math.max(1, ...d.months.flatMap((m) => [m.income, m.expenses]))
  const monthLabel = (m: MonthFigures): string => monthsShort[m.month - 1] ?? String(m.month)
  const figure = (label: string, cents: number, color: string): React.ReactElement => (
    <View style={{ flex: 1 }}>
      <Text style={{ color: p.textMuted, fontSize: typeScale.micro, fontFamily: ty.family.regular, lineHeight: ty.lh(typeScale.micro) }}>{label}</Text>
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={{ color, fontSize: typeScale.heading, fontFamily: interFamily.bold, lineHeight: ty.lh(typeScale.heading), fontVariant: ['tabular-nums'] }}>{formatCurrency(cents)}</Text>
    </View>
  )
  const openArrears = (): void => {
    if (perms.has('loans.view')) router.push('/officer/loans')
    else router.push('/officer/members')
  }

  return (
    <Screen refreshing={money.isRefetching} onRefresh={() => money.refetch()}>
      {money.isError && <StaleBanner />}

      <View style={[card, { padding: spacing.lg }]}>
        <Text style={{ color: p.textMuted, fontSize: typeScale.micro, fontFamily: ty.family.regular, lineHeight: ty.lh(typeScale.micro) }}>{t('mob.offCashTotal')}</Text>
        <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={{ color: p.text, fontSize: typeScale.display, fontFamily: interFamily.extrabold, lineHeight: ty.lh(typeScale.display), fontVariant: ['tabular-nums'] }}>{formatCurrency(d.cash_total)}</Text>
        <View style={{ marginTop: spacing.sm }}>
          {d.wallets.map((w, i) => (
            <DetailRow key={w.id} first={i === 0} icon={/bank/i.test(w.wallet_type) ? 'business-outline' : 'wallet-outline'} label={w.name} value={formatCurrency(w.balance)} />
          ))}
        </View>
      </View>

      <SectionTitle title={t('mob.offThisMonth')} />
      <View style={[card, { padding: spacing.lg }]}>
        <View style={{ flexDirection: 'row', gap: spacing.md }}>
          {figure(t('mob.offMoneyIn'), d.this_month.income, p.success)}
          {figure(t('mob.offMoneyOut'), d.this_month.expenses, p.danger)}
        </View>
        <Text style={{ color: p.textMuted, fontSize: typeScale.micro, fontFamily: ty.family.regular, lineHeight: ty.lh(typeScale.micro), marginTop: spacing.sm }}>{t('mob.offDifference', { amount: formatCurrency(d.this_month.net) })}</Text>
        {/* The last six months: in and out side by side */}
        <View accessible accessibilityLabel={t('mob.offSixMonths')} style={{ flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm, height: 96, marginTop: spacing.lg }}>
          {d.months.map((m) => (
            <View key={`${m.year}-${m.month}`} style={{ flex: 1, alignItems: 'center' }}>
              <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 2, height: 72 }}>
                <View style={{ width: 8, height: Math.max(2, Math.round((m.income / top) * 72)), backgroundColor: p.success, borderRadius: radius.sm }} />
                <View style={{ width: 8, height: Math.max(2, Math.round((m.expenses / top) * 72)), backgroundColor: p.danger, borderRadius: radius.sm }} />
              </View>
              <Text style={{ color: p.textMuted, fontSize: typeScale.micro, fontFamily: ty.family.regular, lineHeight: ty.lh(typeScale.micro), marginTop: spacing.xs }}>{monthLabel(m)}</Text>
            </View>
          ))}
        </View>
      </View>

      <SectionTitle title={t('mob.offFixedDeposits')} />
      <View style={[card, { paddingHorizontal: spacing.lg }]}>
        <DetailRow first icon="lock-closed-outline" label={t('mob.offFdTotal', { n: d.fixed_deposits.count })} value={formatCurrency(d.fixed_deposits.total)} />
        <DetailRow icon="calendar-outline" label={t('mob.offFdNext')} value={d.fixed_deposits.next_maturity ? formatDate(d.fixed_deposits.next_maturity) : null} />
      </View>

      <SectionTitle title={t('mob.offArrears')} />
      <View style={[card, { paddingHorizontal: spacing.lg }]}>
        <ListRow
          first
          icon="alert-circle-outline"
          iconTone={d.arrears.overdue_loans > 0 ? 'danger' : 'success'}
          label={t('mob.offOverdueLoans', { n: d.arrears.overdue_loans })}
          value={formatCurrency(d.arrears.overdue_owed)}
          onPress={d.arrears.can_open ? openArrears : undefined}
        />
        {d.arrears.members_without_fee !== null ? (
          <ListRow icon="person-outline" iconTone={d.arrears.members_without_fee > 0 ? 'warning' : 'success'} label={t('mob.offWithoutFee', { n: d.arrears.members_without_fee })} />
        ) : null}
      </View>
    </Screen>
  )
}
