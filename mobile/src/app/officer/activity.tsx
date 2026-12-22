import React from 'react'
import { View } from 'react-native'
import { useT } from '../../i18n'
import { useOfficerActivity, type OfficerAction } from '../../api/officer'
import { formatDate } from '../../lib/date'
import { formatCurrency } from '../../lib/money'
import { EmptyState, ErrorView, ListRow, ListScreen, SkeletonCards, useListCardEdge } from '../../ui'

// My activity (OFFICER-ROLES §6.11): what I did from the phone, and the role
// changes the office made for me, newest first. Answers "did I record that?"
export default function OfficerActivity(): React.ReactElement {
  const { t, lang } = useT()
  const edge = useListCardEdge()
  const activity = useOfficerActivity()

  if (activity.isPending) return <ListScreen data={[]} keyExtractor={() => ''} renderItem={() => <View />} empty={<SkeletonCards cards={4} />} />
  if (activity.isError && !activity.data) {
    return <ListScreen data={[]} keyExtractor={() => ''} renderItem={() => <View />} empty={<ErrorView onRetry={() => activity.refetch()} />} />
  }
  const rows = activity.data!.actions

  const describe = (a: OfficerAction): { label: string; icon: 'ribbon-outline' | 'close-circle-outline' | 'checkmark-circle-outline' } => {
    const role = a.role_name ? (lang === 'si' ? a.role_name.si : a.role_name.en) : (a.role ?? '')
    if (a.action === 'role_assign') return { label: t('mob.offActRoleGiven', { role }), icon: 'ribbon-outline' }
    if (a.action === 'role_end') return { label: t('mob.offActRoleEnded', { role }), icon: 'close-circle-outline' }
    if (a.action === 'puruka_remove') return { label: t('mob.offActPurukaRemove', { title: a.detail ?? '' }), icon: 'close-circle-outline' }
    if (a.action === 'puruka_restore') return { label: t('mob.offActPurukaRestore', { title: a.detail ?? '' }), icon: 'checkmark-circle-outline' }
    return { label: a.detail || a.action, icon: 'checkmark-circle-outline' }
  }
  const when = (a: OfficerAction): string => {
    const date = formatDate(String(a.at).slice(0, 10))
    return a.by_office && a.by_name ? t('mob.offActByOffice', { date, name: a.by_name }) : date
  }

  return (
    <ListScreen<OfficerAction>
      data={rows}
      keyExtractor={(a) => String(a.id)}
      empty={<EmptyState icon="time-outline" text={t('mob.offNoActivity')} />}
      refreshing={activity.isRefetching}
      onRefresh={() => activity.refetch()}
      renderItem={(a, i) => {
        const d = describe(a)
        return (
          <View style={edge(i === 0, i === rows.length - 1)}>
            <ListRow first={i === 0} icon={d.icon} iconTone={a.action === 'role_end' ? 'warning' : 'brand'} label={d.label} sublabel={when(a)} value={a.amount != null ? formatCurrency(a.amount) : undefined} />
          </View>
        )
      }}
    />
  )
}
