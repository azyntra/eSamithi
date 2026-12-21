import React, { useEffect, useState } from 'react'
import { View } from 'react-native'
import { useRouter } from 'expo-router'
import { useT } from '../../i18n'
import { spacing } from '../../theme'
import { useOfficerMembers, type MemberFilter, type OfficerMemberRow } from '../../api/officer'
import { formatCurrency } from '../../lib/money'
import { EmptyState, ErrorView, Input, ListRow, ListScreen, SegmentedTabs, SkeletonCards, useListCardEdge } from '../../ui'

// Members (OFFICER-ROLES §6.3, members.view): search by name or society ID.
// Officers with members.money also see what each member owes and can list
// only those in arrears. Never a NIC.
export default function OfficerMembers(): React.ReactElement {
  const { t } = useT()
  const router = useRouter()
  const edge = useListCardEdge()
  const [text, setText] = useState('')
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState<MemberFilter>('all')
  // Ask the server once typing pauses, not on every letter
  useEffect(() => {
    const id = setTimeout(() => setQ(text), 350)
    return () => clearTimeout(id)
  }, [text])
  const list = useOfficerMembers(q, filter)
  const pages = list.data?.pages ?? []
  const can = pages[0]?.can
  const rows = pages.flatMap((pg) => pg.members)

  const sub = (r: OfficerMemberRow): string => {
    const parts = [r.society_id]
    if (r.owed !== undefined && r.owed > 0) parts.push(t('mob.offOwes', { amount: formatCurrency(r.owed) }))
    if (r.overdue) parts.push(t('mob.offOverdue'))
    else if (r.fee_paid === false) parts.push(t('mob.offNoFee'))
    return parts.join(' · ')
  }

  const header = (
    <View style={{ marginBottom: spacing.md }}>
      <Input
        label={t('mob.offSearchMembers')}
        value={text}
        onChangeText={setText}
        placeholder={t('mob.offSearchHint')}
        autoCorrect={false}
        autoCapitalize="none"
        returnKeyType="search"
        accessibilityHint={t('mob.offSearchHint')}
      />
      {can?.money ? (
        <SegmentedTabs<MemberFilter>
          options={[{ value: 'all', label: t('mob.offAll') }, { value: 'arrears', label: t('mob.offInArrears') }]}
          value={filter}
          onChange={setFilter}
        />
      ) : null}
    </View>
  )

  if (list.isPending) return <ListScreen data={[]} keyExtractor={() => ''} renderItem={() => <View />} header={header} empty={<SkeletonCards cards={4} />} />
  if (list.isError && !list.data) {
    return <ListScreen data={[]} keyExtractor={() => ''} renderItem={() => <View />} header={header} empty={<ErrorView onRetry={() => list.refetch()} />} />
  }

  return (
    <ListScreen<OfficerMemberRow>
      data={rows}
      keyExtractor={(r) => String(r.id)}
      header={header}
      empty={<EmptyState icon="people-outline" text={q ? t('mob.offNoMatch') : t('mob.offNoMembers')} />}
      refreshing={list.isRefetching && !list.isFetchingNextPage}
      onRefresh={() => list.refetch()}
      onEndReached={() => { if (list.hasNextPage && !list.isFetchingNextPage) void list.fetchNextPage() }}
      renderItem={(r, i) => (
        <View style={edge(i === 0, i === rows.length - 1)}>
          <ListRow
            first={i === 0}
            icon={r.overdue ? 'alert-circle-outline' : 'person-outline'}
            iconTone={r.overdue ? 'danger' : 'brand'}
            label={r.full_name}
            sublabel={sub(r)}
            onPress={() => router.push({ pathname: '/officer/member/[id]', params: { id: String(r.id) } })}
          />
        </View>
      )}
    />
  )
}
