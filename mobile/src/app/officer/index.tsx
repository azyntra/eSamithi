import React from 'react'
import { Text, View } from 'react-native'
import { useRouter } from 'expo-router'
import Ionicons from '@expo/vector-icons/Ionicons'
import { useT } from '../../i18n'
import { useAttendanceEvents } from '../../api/hooks'
import { useOfficer } from '../../lib/officer'
import { radius, spacing, type as typeScale, usePalette } from '../../theme'
import { useType } from '../../typography'
import { Card, EmptyState, ListRow, Screen, SectionTitle } from '../../ui'

// The Officer hub (OFFICER-ROLES §6.2): "Acting as …", what needs doing
// today, then one row per tool. Release O1 has the two tools officers already
// had; later releases add their tools here, never a new tab.
export default function OfficerHub(): React.ReactElement {
  const { t } = useT()
  const p = usePalette()
  const ty = useType()
  const router = useRouter()
  const officer = useOfficer()
  const marks = officer.tools.some((tool) => tool.key === 'attendance')
  const events = useAttendanceEvents(marks)
  const todays = events.data ? events.data.events.filter((e) => e.event_date === events.data!.today) : []

  return (
    <Screen refreshing={events.isRefetching} onRefresh={marks ? () => events.refetch() : undefined}>
      {/* Acting as: in officer colours, so it is never mistaken for the member's own pages */}
      <View
        accessible
        accessibilityRole="header"
        accessibilityLabel={`${t('mob.offActingAs')} ${officer.roleNames}`}
        style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.lg, borderRadius: radius.lg, backgroundColor: p.officer }}
      >
        <Ionicons name="briefcase" size={24} color={p.onOfficer} />
        <View style={{ flex: 1 }}>
          <Text style={{ color: p.onOfficerMuted, fontSize: typeScale.micro, fontFamily: ty.family.semibold, lineHeight: ty.lh(typeScale.micro) }}>{t('mob.offActingAs')}</Text>
          <Text style={{ color: p.onOfficer, fontSize: typeScale.heading, fontFamily: ty.family.bold, lineHeight: ty.lh(typeScale.heading) }}>{officer.roleNames}</Text>
        </View>
      </View>

      {officer.tools.length === 0 ? (
        <View style={{ marginTop: spacing.lg }}>
          <EmptyState icon="briefcase-outline" text={t('mob.offNoTools')} />
        </View>
      ) : (
        <>
          {marks ? (
            <>
              <SectionTitle title={t('mob.offToday')} />
              <Card>
                {todays.length === 0 ? (
                  <ListRow first icon="calendar-outline" label={t('mob.offNothingToday')} />
                ) : (
                  todays.map((e, i) => (
                    <ListRow
                      key={e.id}
                      first={i === 0}
                      icon={e.type === 'funeral' ? 'flower-outline' : e.type === 'meeting' ? 'people-outline' : 'calendar-outline'}
                      iconTone={e.type === 'funeral' ? 'memorial' : e.type === 'meeting' ? 'brand' : 'warning'}
                      label={e.title}
                      sublabel={t('mob.attPresentCount', { count: e.attendee_count ?? 0 })}
                      onPress={() => router.push({ pathname: '/attendance/[id]', params: { id: String(e.id) } })}
                    />
                  ))
                )}
              </Card>
            </>
          ) : null}

          <SectionTitle title={t('mob.offToolsTitle')} />
          <Card>
            {officer.tools.map((tool, i) => (
              <ListRow key={tool.key} first={i === 0} icon={tool.icon} iconTone="brand" label={t(tool.label)} onPress={() => router.push(tool.href)} />
            ))}
          </Card>
          <Text style={{ color: p.textMuted, fontSize: typeScale.caption, fontFamily: ty.family.regular, lineHeight: ty.lh(typeScale.caption), marginTop: spacing.md }}>
            {t('mob.offFooter')}
          </Text>
        </>
      )}
    </Screen>
  )
}
