import React, { useMemo, useState } from 'react'
import { ScrollView, View } from 'react-native'
import Ionicons from '@expo/vector-icons/Ionicons'
import { useT } from '../i18n'
import { radius, spacing, usePalette } from '../theme'
import { formatDate } from '../lib/date'
import { useMinutesList, useNextMeeting, type MinutesRow, type NextMeeting } from '../api/minutes'
import { BottomSheet, Chip, EmptyState, ErrorView, GroupLabel, SkeletonCards, StaleBanner } from './index'
import { DateBlock, useCardStyle } from './v2'
import { ScalePressable } from './pressable'
import { MText, Pill } from './minutes'

// Meeting Agendas in the member app (docs/MEETING-AGENDAS-REQUIREMENTS.md §8.1).

// "09:30" → "9:30 AM" / "පෙ.ව. 9.30"
export function formatMeetingTime(hhmm: string | null | undefined, lang: string): string {
  const m = /^(\d{2}):(\d{2})/.exec(hhmm ?? '')
  if (!m) return ''
  const h = Number(m[1])
  const h12 = h % 12 === 0 ? 12 : h % 12
  if (lang === 'si') return `${h < 12 ? 'පෙ.ව.' : 'ප.ව.'} ${h12}.${m[2]}`
  return `${h12}:${m[2]} ${h < 12 ? 'AM' : 'PM'}`
}

export function useWhenText(): (date: string, time?: string | null, venue?: string | null) => string {
  const { lang } = useT()
  return (date, time, venue) => [formatDate(date), formatMeetingTime(time, lang), venue].filter(Boolean).join(' · ')
}

function countdown(t: ReturnType<typeof useT>['t'], days: number): string {
  if (days <= 0) return t('mob.agToday')
  if (days === 1) return t('mob.agTomorrow')
  return t('mob.agInDays', { n: days })
}

// The next meeting, prominently (AG-BRW-1): the Agendas tab hero and Home
export function NextMeetingCard({ next, onPress, compact }: { next: NextMeeting; onPress: () => void; compact?: boolean }): React.ReactElement {
  const { t } = useT()
  const p = usePalette()
  const card = useCardStyle()
  const when = useWhenText()
  return (
    <ScalePressable
      accessibilityRole="button"
      accessibilityLabel={`${t('mob.agNextMeeting')}, ${next.title}, ${when(next.meeting_date, next.meeting_time, next.venue)}`}
      onPress={onPress}
      scaleTo={0.99}
      style={[card, { padding: spacing.lg, gap: spacing.md, borderWidth: 2, borderColor: p.primary, marginBottom: compact ? 0 : spacing.md }]}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm }}>
        <MText size="micro" weight="bold" color={p.primaryOnSoft} style={{ flex: 1 }}>{t('mob.agNextMeeting')}</MText>
        <Pill tone="brand" text={countdown(t, next.days_until)} />
      </View>
      <View style={{ flexDirection: 'row', gap: spacing.md, alignItems: 'center' }}>
        <DateBlock date={next.meeting_date} tone="brand" large />
        <View style={{ flex: 1, gap: 2 }}>
          <MText size="heading" weight="bold">{next.title}</MText>
          <MText size="caption" color={p.textMuted}>{when(next.meeting_date, next.meeting_time, next.venue)}</MText>
        </View>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <MText size="caption" color={p.textMuted}>{t('mob.agSuggestionsN', { n: next.comment_count })}</MText>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
          <MText weight="bold" color={p.primary}>{t('mob.agRead')}</MText>
          <Ionicons name="chevron-forward" size={18} color={p.primary} />
        </View>
      </View>
    </ScalePressable>
  )
}

const TIMING_TONE = { upcoming: 'brand', today: 'success', past: 'neutral' } as const

export function AgendaRowCard({ row, onPress }: { row: MinutesRow; onPress: () => void }): React.ReactElement {
  const { t, lang } = useT()
  const p = usePalette()
  const card = useCardStyle()
  const meta = [
    formatMeetingTime(row.meeting_time, lang),
    row.venue,
    row.updated ? t('mob.agUpdated') : null,
    t('mob.agSuggestionsN', { n: row.comment_count })
  ].filter(Boolean).join(' · ')
  return (
    <ScalePressable
      accessibilityRole="button"
      accessibilityLabel={`${row.title}, ${formatDate(row.meeting_date)}, ${meta}`}
      onPress={onPress}
      scaleTo={0.99}
      style={[card, { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.md + 2, marginBottom: spacing.sm }]}
    >
      <DateBlock date={row.meeting_date} tone={row.timing === 'past' ? undefined : 'brand'} large />
      <View style={{ flex: 1, gap: 4 }}>
        <MText weight="semibold">{row.title}</MText>
        <MText size="caption" color={p.textMuted}>{meta}</MText>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs }}>
          {row.timing ? <Pill tone={TIMING_TONE[row.timing]} text={t(row.timing === 'today' ? 'mob.agToday' : row.timing === 'past' ? 'mob.agPast' : 'mob.agUpcoming')} /> : null}
          {row.discussion_open === false ? <Pill tone="neutral" text={t('mob.agClosedShort')} /> : null}
        </View>
      </View>
      <Ionicons name="chevron-forward" size={18} color={p.textMuted} />
    </ScalePressable>
  )
}

// The Agendas tab (§8.1.1): the next meeting, other upcoming ones soonest
// first, then past agendas most recent first by month, with year chips
export function AgendaTab({ onOpen }: { onOpen: (id: number) => void }): React.ReactElement {
  const { t, monthsLong } = useT()
  const [year, setYear] = useState<number | undefined>(undefined)
  const next = useNextMeeting(year === undefined)
  const upcoming = useMinutesList(undefined, 'agenda', 'upcoming', year === undefined)
  const past = useMinutesList(year, 'agenda', year === undefined ? 'past' : undefined)
  const all = useMinutesList(undefined, 'agenda')
  const years = all.data?.years ?? []

  const groups = useMemo(() => {
    const out: Array<{ key: string; label: string; rows: MinutesRow[] }> = []
    for (const row of past.data?.items ?? []) {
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
  }, [past.data, monthsLong])

  if (past.isPending || (year === undefined && upcoming.isPending)) return <SkeletonCards cards={3} />
  if (past.isError && !past.data) return <ErrorView onRetry={() => { void past.refetch(); void upcoming.refetch(); void next.refetch() }} />

  const others = (upcoming.data?.items ?? []).filter((r) => r.id !== next.data?.id)
  const nothing = year === undefined && !next.data && others.length === 0 && groups.length === 0

  return (
    <View>
      {past.isError || upcoming.isError ? <StaleBanner /> : null}
      {years.length > 1 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: spacing.sm, paddingVertical: spacing.md }}>
          <Chip label={t('mob.mmAllYears')} selected={year === undefined} onPress={() => setYear(undefined)} />
          {years.map((y) => <Chip key={y} label={String(y)} selected={year === y} onPress={() => setYear(y)} />)}
        </ScrollView>
      ) : <View style={{ height: spacing.md }} />}

      {nothing ? <EmptyState icon="calendar-outline" text={t('mob.agEmpty')} /> : null}

      {year === undefined && !nothing ? (
        next.data ? (
          <NextMeetingCard next={next.data} onPress={() => onOpen(next.data!.id)} />
        ) : (
          <NoUpcoming />
        )
      ) : null}

      {year === undefined && others.length > 0 ? (
        <>
          <GroupLabel>{t('mob.agUpcomingGroup')}</GroupLabel>
          {others.map((row) => <AgendaRowCard key={row.id} row={row} onPress={() => onOpen(row.id)} />)}
        </>
      ) : null}

      {groups.length > 0 && year === undefined ? <GroupLabel>{t('mob.agPastGroup')}</GroupLabel> : null}
      {groups.map((g) => (
        <View key={g.key}>
          <MText size="caption" weight="semibold" style={{ marginTop: spacing.sm, marginBottom: spacing.xs }}>{g.label}</MText>
          {g.rows.map((row) => <AgendaRowCard key={row.id} row={row} onPress={() => onOpen(row.id)} />)}
        </View>
      ))}
    </View>
  )
}

function NoUpcoming(): React.ReactElement {
  const { t } = useT()
  const p = usePalette()
  return (
    <View style={{ borderRadius: radius.md, borderWidth: 1, borderStyle: 'dashed', borderColor: p.borderStrong, padding: spacing.lg, marginBottom: spacing.md, flexDirection: 'row', gap: spacing.md, alignItems: 'center' }}>
      <Ionicons name="calendar-clear-outline" size={24} color={p.textMuted} />
      <MText size="caption" color={p.textMuted} style={{ flex: 1 }}>{t('mob.agNoneUpcoming')}</MText>
    </View>
  )
}

// A meeting time without a native picker (OTA-safe): hours and quarter hours
export function TimeField({ label, value, onChange }: { label: string; value: string | null; onChange: (v: string | null) => void }): React.ReactElement {
  const { t, lang } = useT()
  const p = usePalette()
  const [open, setOpen] = useState(false)
  const [hour, setHour] = useState<number>(value ? Number(value.slice(0, 2)) : 9)
  const hours = Array.from({ length: 17 }, (_, i) => i + 6)
  const minutes = [0, 15, 30, 45]
  const pick = (h: number, m: number): void => {
    onChange(`${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`)
    setOpen(false)
  }
  const shown = formatMeetingTime(value, lang)
  return (
    <View style={{ gap: spacing.xs }}>
      <MText size="caption" weight="semibold">{label}</MText>
      <ScalePressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${shown || t('mob.agNoTime')}`}
        onPress={() => setOpen(true)}
        style={{ minHeight: 52, borderWidth: 1.5, borderColor: p.borderStrong, borderRadius: radius.md, paddingHorizontal: spacing.md, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: p.surface }}
      >
        <MText color={shown ? p.text : p.textSubtle}>{shown || t('mob.agNoTime')}</MText>
        <Ionicons name="time-outline" size={20} color={p.textMuted} />
      </ScalePressable>
      <BottomSheet visible={open} onClose={() => setOpen(false)} title={label}>
        <View style={{ flexDirection: 'row', gap: spacing.md }}>
          <ScrollView style={{ flex: 1, maxHeight: 300 }} contentContainerStyle={{ gap: spacing.xs }} nestedScrollEnabled>
            {hours.map((h) => (
              <Chip key={h} label={formatMeetingTime(`${String(h).padStart(2, '0')}:00`, lang)} selected={hour === h} onPress={() => setHour(h)} />
            ))}
          </ScrollView>
          <View style={{ flex: 1, gap: spacing.xs }}>
            {minutes.map((m) => (
              <Chip key={m} label={formatMeetingTime(`${String(hour).padStart(2, '0')}:${String(m).padStart(2, '0')}`, lang)} selected={value === `${String(hour).padStart(2, '0')}:${String(m).padStart(2, '0')}`} onPress={() => pick(hour, m)} />
            ))}
            {value ? <Chip label={t('mob.agClearTime')} icon="close-outline" selected={false} onPress={() => { onChange(null); setOpen(false) }} /> : null}
          </View>
        </View>
      </BottomSheet>
    </View>
  )
}
