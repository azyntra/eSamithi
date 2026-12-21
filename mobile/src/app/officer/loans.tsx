import React, { useState } from 'react'
import { Text, View } from 'react-native'
import { useRouter } from 'expo-router'
import { useT } from '../../i18n'
import { spacing, type as typeScale, usePalette } from '../../theme'
import { useType } from '../../typography'
import { useOfficerLoans, type LoanList, type OfficerLoanRow } from '../../api/officer'
import { formatDate } from '../../lib/date'
import { formatCurrency } from '../../lib/money'
import { EmptyState, ErrorView, ListRow, ListScreen, SegmentedTabs, SkeletonCards, useListCardEdge } from '../../ui'

// Loans (OFFICER-ROLES §6.11, loans.view): running loans, those in arrears
// and recently closed ones. Read-only; each opens the loan as its member sees it.
export default function OfficerLoans(): React.ReactElement {
  const { t } = useT()
  const p = usePalette()
  const ty = useType()
  const router = useRouter()
  const edge = useListCardEdge()
  const [list, setList] = useState<LoanList>('active')
  const loans = useOfficerLoans(list)
  const pages = loans.data?.pages ?? []
  const rows = pages.flatMap((pg) => pg.loans)
  const first = pages[0]

  const header = (
    <View style={{ marginBottom: spacing.md, gap: spacing.md }}>
      <SegmentedTabs<LoanList>
        options={[
          { value: 'active', label: t('mob.offLoansActive') },
          { value: 'arrears', label: t('mob.offLoansArrears') },
          { value: 'closed', label: t('mob.offLoansClosed') }
        ]}
        value={list}
        onChange={setList}
      />
      {first && list !== 'closed' ? (
        <Text style={{ color: p.textMuted, fontSize: typeScale.caption, fontFamily: ty.family.regular, lineHeight: ty.lh(typeScale.caption) }}>
          {t('mob.offLoansSummary', { n: first.count, amount: formatCurrency(first.total_owed) })}
        </Text>
      ) : null}
    </View>
  )

  if (loans.isPending) return <ListScreen data={[]} keyExtractor={() => ''} renderItem={() => <View />} header={header} empty={<SkeletonCards cards={4} />} />
  if (loans.isError && !loans.data) {
    return <ListScreen data={[]} keyExtractor={() => ''} renderItem={() => <View />} header={header} empty={<ErrorView onRetry={() => loans.refetch()} />} />
  }

  const owed = (l: OfficerLoanRow): number => l.principal_owed + l.interest_owed + l.fines_owed
  return (
    <ListScreen<OfficerLoanRow>
      data={rows}
      keyExtractor={(l) => String(l.id)}
      header={header}
      empty={<EmptyState icon="cash-outline" text={t('mob.offNoLoans')} />}
      refreshing={loans.isRefetching && !loans.isFetchingNextPage}
      onRefresh={() => loans.refetch()}
      onEndReached={() => { if (loans.hasNextPage && !loans.isFetchingNextPage) void loans.fetchNextPage() }}
      renderItem={(l, i) => (
        <View style={edge(i === 0, i === rows.length - 1)}>
          <ListRow
            first={i === 0}
            icon={l.status === 'Overdue' ? 'alert-circle-outline' : list === 'closed' ? 'checkmark-circle-outline' : 'cash-outline'}
            iconTone={l.status === 'Overdue' ? 'danger' : list === 'closed' ? 'success' : 'brand'}
            label={l.member_name}
            sublabel={list === 'closed'
              ? `${l.society_id} · ${t('mob.offClosedOn', { date: l.last_payment_date ? formatDate(l.last_payment_date) : '—' })}`
              : `${l.society_id} · ${t('mob.loanIssued', { date: formatDate(l.date_issued) })}`}
            value={list === 'closed' ? formatCurrency(l.principal_amount) : formatCurrency(owed(l))}
            onPress={() => router.push({ pathname: '/officer/loan/[id]', params: { id: String(l.id) } })}
          />
        </View>
      )}
    />
  )
}
