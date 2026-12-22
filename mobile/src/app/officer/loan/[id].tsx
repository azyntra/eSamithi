import React from 'react'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useT } from '../../../i18n'
import { useSocietyInfo } from '../../../api/hooks'
import { useOfficerLoan } from '../../../api/officer'
import { ErrorView, ListRow, Screen, SkeletonCards, StaleBanner, useCardStyle } from '../../../ui'
import { LoanView } from '../../../ui/LoanView'
import { spacing } from '../../../theme'
import { View } from 'react-native'

// Any loan, read-only, exactly as its member sees it (OFFICER-ROLES §6.11),
// with whose loan it is on top. No receipts and no "ask for more": those are
// the borrower's.
export default function OfficerLoan(): React.ReactElement {
  const { t } = useT()
  const router = useRouter()
  const card = useCardStyle()
  const { id } = useLocalSearchParams<{ id: string }>()
  const loan = useOfficerLoan(parseInt(id ?? '0', 10))
  const society = useSocietyInfo()

  if (loan.isPending) return <Screen><SkeletonCards cards={3} /></Screen>
  if (loan.isError && !loan.data) {
    return (
      <Screen refreshing={loan.isRefetching} onRefresh={() => loan.refetch()}>
        <ErrorView onRetry={() => loan.refetch()} />
      </Screen>
    )
  }
  const d = loan.data!
  return (
    <Screen refreshing={loan.isRefetching} onRefresh={() => loan.refetch()}>
      {loan.isError && <StaleBanner />}
      <View style={[card, { paddingHorizontal: spacing.lg, marginBottom: spacing.md }]}>
        <ListRow
          first
          icon="person-outline"
          label={d.member_name}
          sublabel={`${t('mob.memberNo')} ${d.society_id}`}
          onPress={() => router.push({ pathname: '/officer/member/[id]', params: { id: String(d.member_id) } })}
        />
      </View>
      <LoanView d={d} society={society.data} />
    </Screen>
  )
}
