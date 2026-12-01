import React, { useEffect, useMemo, useState } from 'react'
import { ScrollView, View } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import * as SecureStore from '../../lib/storage'
import { useQueryClient } from '@tanstack/react-query'
import { useT } from '../../i18n'
import { spacing, usePalette } from '../../theme'
import { useProfile } from '../../api/hooks'
import { useAuth } from '../../auth/AuthContext'
import { minutesKeys, useMinutesList, type Category, type MinutesRow } from '../../api/minutes'
import { Chip, EmptyState, ErrorView, Fab, GroupLabel, Screen, SegmentedTabs, SkeletonCards, StaleBanner } from '../../ui'
import { MinutesRowCard } from '../../ui/minutes'
import { AgendaTab } from '../../ui/agendas'

export { ErrorBoundary } from '../../ui/ErrorScreen'

// The last tab chosen, per society, so Meeting Records opens where the member
// left it (docs/MEETING-AGENDAS-REQUIREMENTS.md AG-NAV-1)
const tabKey = (slug: string | undefined): string => `esamithi.mr.tab.${slug ?? 'default'}`

// Me → Meeting Records (MINUTES §4.2, §8.1.1; AGENDAS §4.1, §8.1.1):
// Meeting Minutes and Meeting Agendas. A push or notice about an agenda opens
// with ?category=agenda.
export default function MeetingRecords(): React.ReactElement {
  const { t } = useT()
  const p = usePalette()
  const router = useRouter()
  const params = useLocalSearchParams<{ category?: string }>()
  const { activeProfile } = useAuth()
  const profile = useProfile()
  const [tab, setTab] = useState<Category>(params.category === 'agenda' ? 'agenda' : 'minutes')
  const secretary = profile.data?.permissions?.includes('minutes') === true
  const qc = useQueryClient()
  const [refreshing, setRefreshing] = useState(false)
  const refresh = async (): Promise<void> => {
    setRefreshing(true)
    await qc.invalidateQueries({ queryKey: minutesKeys.all }).catch(() => {})
    setRefreshing(false)
  }

  useEffect(() => {
    if (params.category) return
    let live = true
    SecureStore.getItemAsync(tabKey(activeProfile?.slug))
      .then((v) => { if (live && v === 'agenda') setTab('agenda') })
      .catch(() => {})
    return () => { live = false }
  }, [activeProfile?.slug, params.category])

  const choose = (next: Category): void => {
    setTab(next)
    SecureStore.setItemAsync(tabKey(activeProfile?.slug), next).catch(() => {})
  }

  return (
    <View style={{ flex: 1, backgroundColor: p.bg }}>
      <Screen refreshing={refreshing} onRefresh={() => void refresh()}>
        <SegmentedTabs<Category>
          options={[
            { value: 'minutes', label: t('mob.mmCategoryMinutes') },
            { value: 'agenda', label: t('mob.agCategory') }
          ]}
          value={tab}
          onChange={choose}
        />
        {tab === 'agenda' ? (
          <AgendaTab onOpen={(id) => router.push(`/meeting-records/${id}`)} />
        ) : (
          <MinutesTab onOpen={(id) => router.push(`/meeting-records/${id}`)} />
        )}
        <View style={{ height: secretary ? 88 : spacing.lg }} />
      </Screen>
      {secretary ? (
        tab === 'agenda'
          ? <Fab icon="create-outline" label={t('mob.agPrepare')} onPress={() => router.push({ pathname: '/meeting-records/secretary', params: { category: 'agenda' } })} />
          : <Fab icon="create-outline" label={t('mob.mmPrepare')} onPress={() => router.push({ pathname: '/meeting-records/secretary', params: { category: 'minutes' } })} />
      ) : null}
    </View>
  )
}

// The latest published minutes first, grouped by the month of the meeting
function MinutesTab({ onOpen }: { onOpen: (id: number) => void }): React.ReactElement {
  const { t, monthsLong } = useT()
  const [year, setYear] = useState<number | undefined>(undefined)
  const list = useMinutesList(year)
  const all = useMinutesList()

  const groups = useMemo(() => {
    const out: Array<{ key: string; label: string; rows: MinutesRow[] }> = []
    for (const row of list.data?.items ?? []) {
      const [y, m] = row.meeting_date.split('-')
      const key = `${y}-${m}`
      let g = out.find((x) => x.key === key)
      if (!g) {
        g = { key, label: `${monthsLong[Number(m) - 1] ?? m} ${y}`, rows: [] }
        out.push(g)
      }
      g.rows.push(row)
    }
    return out
  }, [list.data, monthsLong])

  const years = all.data?.years ?? []

  return (
    <View>
      {years.length > 1 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: spacing.sm, paddingVertical: spacing.md }}>
          <Chip label={t('mob.mmAllYears')} selected={year === undefined} onPress={() => setYear(undefined)} />
          {years.map((y) => <Chip key={y} label={String(y)} selected={year === y} onPress={() => setYear(y)} />)}
        </ScrollView>
      ) : <View style={{ height: spacing.md }} />}

      {list.isPending ? (
        <SkeletonCards cards={3} />
      ) : list.isError && !list.data ? (
        <ErrorView onRetry={() => void list.refetch()} />
      ) : (
        <>
          {list.isError ? <StaleBanner /> : null}
          {groups.length === 0 ? (
            <EmptyState icon="book-outline" text={t('mob.mmEmpty')} />
          ) : groups.map((g) => (
            <View key={g.key}>
              <GroupLabel>{g.label}</GroupLabel>
              {g.rows.map((row) => <MinutesRowCard key={row.id} row={row} onPress={() => onOpen(row.id)} />)}
            </View>
          ))}
        </>
      )}
    </View>
  )
}
