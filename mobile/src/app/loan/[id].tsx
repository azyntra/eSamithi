import React from 'react'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useLoan, useSocietyInfo } from '../../api/hooks'
import { ErrorView, Screen, SkeletonCards, StaleBanner } from '../../ui'
import { LoanView } from '../../ui/LoanView'

// One loan (redesign §6.3.2): the ring and what is still to pay lead; each
// repayment shows its split as a small table instead of a run-on line.
export default function LoanDetail(): React.ReactElement {
  const router = useRouter()
  const { id } = useLocalSearchParams<{ id: string }>()
  const loan = useLoan(parseInt(id ?? '0', 10))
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
      <LoanView
        d={d}
        society={society.data}
        onIncrease={() => router.push({ pathname: '/new-request', params: { loan: String(d.id) } })}
        onOpenPayment={(id) => router.push({ pathname: '/receipt/[kind]/[id]', params: { kind: 'loan-payment', id: String(id) } })}
      />
    </Screen>
  )
}
