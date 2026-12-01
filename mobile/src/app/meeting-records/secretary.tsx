import React, { useEffect, useState } from 'react'
import { View, Platform } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useQueryClient } from '@tanstack/react-query'
import { useT } from '../../i18n'
import { WebNotYet } from '../../ui/WebNotYet'
import { spacing, usePalette } from '../../theme'
import { formatDate } from '../../lib/date'
import { errorCode, formatDuration, minutesApi, putDraft, useSecretaryHub, type Category, type MinutesRow } from '../../api/minutes'
import { useProfile } from '../../api/hooks'
import { Button, Callout, ErrorView, GroupLabel, ListRow, Screen, SegmentedTabs, SkeletonCards, useCardStyle, useToast } from '../../ui'
import { MText } from '../../ui/minutes'
import { useWhenText } from '../../ui/agendas'

export { ErrorBoundary } from '../../ui/ErrorScreen'

// The Secretary's starting point (MINUTES §8.2.1, AGENDAS §8.2.1). One kind of
// record at a time — Agendas | Minutes — and on each the same three steps in
// the same order: start a new one, continue a draft, update a published one.
function SecretaryHub(): React.ReactElement {
  const { t } = useT()
  const router = useRouter()
  const toast = useToast()
  const qc = useQueryClient()
  const params = useLocalSearchParams<{ category?: string }>()
  const profile = useProfile()
  const isSecretary = profile.data?.permissions?.includes('minutes') === true
  const hub = useSecretaryHub(isSecretary)
  const [tab, setTab] = useState<Category>(params.category === 'minutes' ? 'minutes' : 'agenda')
  const [busy, setBusy] = useState<number | null>(null)

  // Reassigned while away: say so once and leave (§9)
  useEffect(() => {
    if (hub.isError && errorCode(hub.error) === 'NOT_SECRETARY') {
      toast.show('info', t('mob.mmNotSecretary'))
      void qc.invalidateQueries({ queryKey: ['me', 'profile'] })
      router.back()
    }
  }, [hub.isError, hub.error, qc, router, t, toast])

  if (profile.isPending || (isSecretary && hub.isPending)) return <Screen><SkeletonCards cards={3} /></Screen>
  if (!isSecretary) {
    return (
      <Screen>
        <Callout icon="lock-closed-outline" tone="warning" text={t('mob.mmNotSecretary')} />
      </Screen>
    )
  }
  if (hub.isError || !hub.data) return <Screen><ErrorView onRetry={() => void hub.refetch()} /></Screen>

  const update = async (reportId: number): Promise<void> => {
    setBusy(reportId)
    try {
      putDraft(qc, await minutesApi.startRevision(reportId))
      router.push(`/meeting-records/draft/${reportId}`)
    } catch {
      toast.show('error', t('mob.errorLoad'))
    } finally {
      setBusy(null)
    }
  }

  const { agendas } = hub.data
  const minutes = { drafts: hub.data.drafts, published: hub.data.published, open: hub.data.open_comments }

  return (
    <Screen refreshing={hub.isRefetching} onRefresh={() => void hub.refetch()}>
      {agendas ? (
        <View style={{ marginBottom: spacing.lg }}>
          <SegmentedTabs<Category>
            options={[
              { value: 'agenda', label: t('mob.agCategory') },
              { value: 'minutes', label: t('mob.mmCategoryMinutes') }
            ]}
            value={tab}
            onChange={setTab}
          />
        </View>
      ) : null}

      {agendas && tab === 'agenda' ? (
        <Side
          addLabel={t('mob.agAdd')}
          onAdd={() => router.push({ pathname: '/meeting-records/draft/[id]', params: { id: 'new', category: 'agenda' } })}
          intro={t('mob.agHubIntro')}
          waiting={agendas.open_suggestions > 0 ? t('mob.agSuggestionsToAnswer', { n: agendas.open_suggestions }) : null}
          drafts={agendas.drafts.map((d) => ({ id: d.report_id, title: d.title, date: d.meeting_date, time: d.meeting_time ?? null, pages: d.page_count, revision: d.is_revision }))}
          publishedTitle={t('mob.agHubPublished')}
          published={agendas.upcoming}
          noPublished={t('mob.agHubNoneUpcoming')}
          updateLabel={t('mob.agUpdate')}
          busy={busy}
          onOpen={(id) => router.push(`/meeting-records/${id}`)}
          onDraft={(id) => router.push(`/meeting-records/draft/${id}`)}
          onUpdate={(id) => void update(id)}
          agenda
        />
      ) : (
        <Side
          addLabel={t('mob.mmNewMinutes')}
          onAdd={() => router.push('/meeting-records/draft/new')}
          intro={t('mob.mmHubIntro')}
          waiting={minutes.open > 0 ? t('mob.mmCommentsToAnswer', { n: minutes.open }) : null}
          drafts={minutes.drafts.map((d) => ({ id: d.report_id, title: d.title, date: d.meeting_date, time: null, pages: d.page_count, revision: d.is_revision, audioMs: d.audio_ms }))}
          publishedTitle={t('mob.mmPublished')}
          published={minutes.published}
          noPublished={t('mob.mmEmpty')}
          updateLabel={t('mob.mmUpdateMinutes')}
          busy={busy}
          onOpen={(id) => router.push(`/meeting-records/${id}`)}
          onDraft={(id) => router.push(`/meeting-records/draft/${id}`)}
          onUpdate={(id) => void update(id)}
        />
      )}
      <View style={{ height: spacing.xl }} />
    </Screen>
  )
}

interface DraftItem { id: number; title: string; date: string; time: string | null; pages: number; revision: boolean; audioMs?: number | null }

// 1 start a new one · 2 continue a draft · 3 update a published one
function Side({
  addLabel, onAdd, intro, waiting, drafts, publishedTitle, published, noPublished, updateLabel, busy, onOpen, onDraft, onUpdate, agenda
}: {
  addLabel: string
  onAdd: () => void
  intro: string
  waiting: string | null
  drafts: DraftItem[]
  publishedTitle: string
  published: MinutesRow[]
  noPublished: string
  updateLabel: string
  busy: number | null
  onOpen: (id: number) => void
  onDraft: (id: number) => void
  onUpdate: (id: number) => void
  agenda?: boolean
}): React.ReactElement {
  const { t } = useT()
  const p = usePalette()
  const card = useCardStyle()
  const when = useWhenText()

  return (
    <View>
      <Button label={addLabel} icon="add-circle-outline" onPress={onAdd} />
      <MText size="caption" color={p.textMuted} style={{ marginTop: spacing.sm }}>{intro}</MText>

      {waiting ? (
        <View style={{ marginTop: spacing.lg }}>
          <Callout icon="chatbubbles-outline" tone="warning" text={waiting} />
        </View>
      ) : null}

      {drafts.length > 0 ? (
        <>
          <GroupLabel>{t('mob.hubDraftsGroup')}</GroupLabel>
          <View style={[card, { paddingVertical: 0 }]}>
            {drafts.map((d, i) => (
              <ListRow
                key={d.id}
                first={i === 0}
                icon={d.revision ? 'git-branch-outline' : 'document-text-outline'}
                iconTone="warning"
                label={d.title}
                sublabel={[
                  agenda ? when(d.date, d.time) : formatDate(d.date),
                  d.pages === 0 ? t('mob.hubNoPagesYet') : t('mob.mmPagesN', { n: d.pages }),
                  d.audioMs ? t('mob.mmRecordingN', { d: formatDuration(d.audioMs) }) : null,
                  d.revision ? t('mob.mmUpdateDraft') : null
                ].filter(Boolean).join(' · ')}
                onPress={() => onDraft(d.id)}
              />
            ))}
          </View>
        </>
      ) : null}

      <GroupLabel>{publishedTitle}</GroupLabel>
      {published.length === 0 ? (
        <MText size="caption" color={p.textMuted}>{noPublished}</MText>
      ) : published.map((row) => (
        <View key={row.id} style={[card, { paddingVertical: 0, marginBottom: spacing.md }]}>
          <ListRow
            first
            icon={agenda ? 'calendar-outline' : 'book-outline'}
            iconTone="success"
            label={row.title}
            sublabel={[
              agenda ? when(row.meeting_date, row.meeting_time) : formatDate(row.meeting_date),
              agenda ? t('mob.agSuggestionsN', { n: row.comment_count }) : t('mob.mmVersion', { n: row.version_no ?? '—' }),
              row.open_comment_count > 0 ? t('mob.hubOpenN', { n: row.open_comment_count }) : null
            ].filter(Boolean).join(' · ')}
            onPress={() => onOpen(row.id)}
          />
          <ListRow
            icon="create-outline"
            label={busy === row.id ? t('mob.hubOpening') : updateLabel}
            onPress={() => { if (busy === null) onUpdate(row.id) }}
          />
        </View>
      ))}
    </View>
  )
}

// The Secretary's tools come to the iPhone website in phase W3
// (docs/MEMBER-PWA-REQUIREMENTS.md §6); until then, a pointer
export default function SecretaryRoute(): React.ReactElement {
  return Platform.OS === 'web' ? <WebNotYet textKey="mob.secWebSoon" icon="create-outline" /> : <SecretaryHub />
}
