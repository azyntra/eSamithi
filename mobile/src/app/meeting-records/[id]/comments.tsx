import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Alert, FlatList, KeyboardAvoidingView, TextInput, View } from 'react-native'
import { useLocalSearchParams, useNavigation, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Ionicons from '@expo/vector-icons/Ionicons'
import { useQueryClient } from '@tanstack/react-query'
import * as SecureStore from '../../../lib/storage'
import { useAuth } from '../../../auth/AuthContext'
import { useT } from '../../../i18n'
import { radius, spacing, type as typeScale, usePalette } from '../../../theme'
import { useType } from '../../../typography'
import { formatDate } from '../../../lib/date'
import { uuid4 } from '../../../lib/attendance'
import { hasAudioPlayback } from '../../../lib/audioSupport'
import { commentParts, errorCode, minutesApi, minutesKeys, useMinutesComments, useMinutesReport, type MinutesComment } from '../../../api/minutes'
import { BottomSheet, Button, EmptyState, ErrorView, Input, ListRow, SegmentedTabs, SkeletonCards, useCardStyle, useToast } from '../../../ui'
import { ScalePressable } from '../../../ui/pressable'
import { MText, Pill } from '../../../ui/minutes'

export { ErrorBoundary } from '../../../ui/ErrorScreen'

type Filter = 'all' | 'open' | 'addressed' | 'noted'

// A suggestion being typed survives leaving the screen (AGENDAS AG-CMT-5)
const textKey = (slug: string | undefined, id: number): string => `esamithi.mr.typed.${slug ?? 'default'}.${id}`
const DELETE_WINDOW_MS = 15 * 60 * 1000

// Comments (§8.1.4): one thread across every version. Members point out
// mistakes ("page 3", "12:34" become tappable); the Secretary replies and
// marks a correction fixed in a version.
export default function MinutesComments(): React.ReactElement {
  const { id } = useLocalSearchParams<{ id: string }>()
  const reportId = Number(id)
  const { t } = useT()
  const p = usePalette()
  const ty = useType()
  const card = useCardStyle()
  const insets = useSafeAreaInsets()
  const router = useRouter()
  const toast = useToast()
  const qc = useQueryClient()
  const report = useMinutesReport(reportId)
  const comments = useMinutesComments(reportId)
  const { activeProfile } = useAuth()
  const [filter, setFilter] = useState<Filter>('all')
  const [text, setText] = useState('')
  const [replyTo, setReplyTo] = useState<MinutesComment | null>(null)
  const [menu, setMenu] = useState<MinutesComment | null>(null)
  const [hiding, setHiding] = useState<MinutesComment | null>(null)
  const [reason, setReason] = useState('')
  const [sending, setSending] = useState(false)
  // One ref per message: a retried send never posts it twice
  const ref = useRef(uuid4())

  const can = report.data?.can
  // Meeting Agendas: suggestions any member can reply to, Added / Noted, and
  // a thread that closes after the meeting day (AGENDAS §8.1.3)
  const isAgenda = report.data?.report.category === 'agenda'
  const closed = isAgenda && report.data?.agenda?.discussion.open === false
  const canStatus = Boolean(can?.publish || can?.moderate)
  const navigation = useNavigation()
  useEffect(() => {
    if (isAgenda) navigation.setOptions({ title: t('mob.agSuggestions') })
  }, [isAgenda, navigation, t])

  useEffect(() => {
    let live = true
    SecureStore.getItemAsync(textKey(activeProfile?.slug, reportId))
      .then((v) => { if (live && v) setText((cur) => cur || v) })
      .catch(() => {})
    return () => { live = false }
  }, [activeProfile?.slug, reportId])
  useEffect(() => {
    const key = textKey(activeProfile?.slug, reportId)
    const timer = setTimeout(() => {
      ;(text.trim() ? SecureStore.setItemAsync(key, text) : SecureStore.deleteItemAsync(key)).catch(() => {})
    }, 600)
    return () => clearTimeout(timer)
  }, [text, activeProfile?.slug, reportId])
  const latest = report.data?.report.latest_version_no ?? null
  const pageCount = report.data?.version.page_count ?? 0
  const published = (report.data?.versions ?? []).filter((v) => v.state === 'published' && v.version_no !== null).map((v) => v.version_no as number)

  const threads = useMemo(() => {
    const items = comments.data ?? []
    return items
      .filter((c) => c.parent_id === null)
      .filter((c) => filter === 'all' || (!c.hidden && !c.deleted && c.status === filter))
      .map((c) => ({ ...c, replies: items.filter((r) => r.parent_id === c.id) }))
      .reverse()
  }, [comments.data, filter])

  const refresh = (): Promise<void> => qc.invalidateQueries({ queryKey: minutesKeys.all })

  const send = async (): Promise<void> => {
    const body = text.trim()
    if (!body || sending) return
    setSending(true)
    try {
      if (replyTo && can?.publish) await minutesApi.reply(replyTo.id, body, ref.current)
      else await minutesApi.comment(reportId, { client_ref: ref.current, body, version_no: latest ?? undefined, parent_id: replyTo?.id })
      ref.current = uuid4()
      setText('')
      SecureStore.deleteItemAsync(textKey(activeProfile?.slug, reportId)).catch(() => {})
      setReplyTo(null)
      await refresh()
    } catch (err) {
      // The text stays in the box for another try (AG-CMT-4)
      const code = errorCode(err)
      toast.show('error', code === 'RATE_LIMITED' ? t('mob.mmTooMany') : code === 'DISCUSSION_CLOSED' ? t('mob.agClosed') : isAgenda ? t('mob.agSendFailed') : t('mob.mmSendFailed'))
      if (code === 'DISCUSSION_CLOSED') void report.refetch()
    } finally {
      setSending(false)
    }
  }

  const run = async (fn: () => Promise<unknown>, done: string): Promise<void> => {
    setMenu(null)
    try {
      await fn()
      await refresh()
      toast.show('success', done)
    } catch {
      toast.show('error', t('mob.errorLoad'))
    }
  }

  const onMention = (part: ReturnType<typeof commentParts>[number]): void => {
    if (part.kind === 'page') router.navigate({ pathname: '/meeting-records/[id]', params: { id: String(reportId), page: String(part.page) } })
    else if (part.kind === 'time') {
      if (hasAudioPlayback()) router.navigate({ pathname: '/meeting-records/[id]', params: { id: String(reportId), t: String(part.ms) } })
      else toast.show('info', t('mob.mmListenNeedsUpdate'))
    }
  }

  const renderBody = (c: MinutesComment): React.ReactElement | null => {
    if (c.deleted) return <MText size="caption" color={p.textMuted} style={{ fontStyle: 'italic' }}>{t('mob.mmCommentRemoved')}</MText>
    if (c.hidden && c.body === null) return <MText size="caption" color={p.textMuted} style={{ fontStyle: 'italic' }}>{t('mob.mmCommentHidden')}</MText>
    if (c.body === null) return null
    return (
      <MText>
        {commentParts(c.body, pageCount).map((part, i) =>
          part.kind === 'text' ? (
            <MText key={i}>{part.text}</MText>
          ) : (
            <MText key={i} weight="semibold" color={p.primaryOnSoft} style={{ backgroundColor: p.primarySoft }} onPress={() => onMention(part)} accessibilityRole="link">
              {` ${part.text} `}
            </MText>
          )
        )}
      </MText>
    )
  }

  const header = (c: MinutesComment): React.ReactElement => (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm }}>
      <MText size="caption" weight="semibold">{c.deleted ? '' : c.author_name}</MText>
      {c.is_secretary ? <Pill tone="brand" text={t('mob.mmSecretary')} /> : c.is_office ? <Pill tone="neutral" text={t('mob.mmOffice')} /> : null}
      <MText size="micro" color={p.textMuted}>
        {formatDate(String(c.created_at).slice(0, 10))} {formatClock(c.created_at)}{isAgenda ? '' : ` · ${t('mob.mmOnVersion', { n: c.version_no })}`}
      </MText>
    </View>
  )

  if (report.isPending || comments.isPending) return <View style={{ flex: 1, backgroundColor: p.bg, padding: spacing.lg }}><SkeletonCards cards={3} /></View>
  if (report.isError || comments.isError) return <View style={{ flex: 1, backgroundColor: p.bg, padding: spacing.lg }}><ErrorView onRetry={() => { void report.refetch(); void comments.refetch() }} /></View>

  const canDelete = (c: MinutesComment): boolean => c.is_mine && !c.deleted && Date.now() - new Date(c.created_at).getTime() < DELETE_WINDOW_MS

  return (
    // 'padding' on Android too: the view adds only the part of the keyboard
    // that actually overlaps it, so it is right whether or not Android
    // resized the window (edge-to-edge apps are not resized)
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: p.bg }} behavior="padding">
      <FlatList
        data={threads}
        keyExtractor={(c) => String(c.id)}
        contentContainerStyle={{ padding: spacing.lg, gap: spacing.sm + 2 }}
        ListHeaderComponent={
          <SegmentedTabs<Filter>
            options={isAgenda
              ? [
                  { value: 'all', label: t('mob.mmFilterAll') },
                  { value: 'open', label: t('mob.mmFilterOpen') },
                  { value: 'addressed', label: t('mob.agFilterAdded') },
                  { value: 'noted', label: t('mob.agNoted') }
                ]
              : [
                  { value: 'all', label: t('mob.mmFilterAll') },
                  { value: 'open', label: t('mob.mmFilterOpen') },
                  { value: 'addressed', label: t('mob.mmFilterFixed') }
                ]}
            value={filter}
            onChange={setFilter}
          />
        }
        ListEmptyComponent={<EmptyState icon="chatbubbles-outline" text={isAgenda ? t('mob.agNoSuggestions') : t('mob.mmNoComments')} />}
        renderItem={({ item: c }) => (
          <ScalePressable
            accessibilityRole="button"
            accessibilityHint={t('mob.mmCommentActionsHint')}
            onPress={() => setMenu(c)}
            scaleTo={0.99}
            style={[card, { padding: spacing.md + 2, gap: spacing.sm }]}
          >
            {header(c)}
            {renderBody(c)}
            {!c.deleted && !c.hidden ? (
              isAgenda ? (
                c.status === 'addressed' ? <Pill tone="success" text={t('mob.agAdded')} /> : c.status === 'noted' ? <Pill tone="neutral" text={t('mob.agNoted')} /> : null
              ) : c.status === 'addressed'
                ? <Pill tone="success" text={t('mob.mmFixedIn', { n: c.addressed_in_version_no ?? '' })} />
                : <Pill tone="warning" text={t('mob.mmOpen')} />
            ) : null}
            {c.replies.map((r) => (
              <View key={r.id} style={{ marginLeft: spacing.md, padding: spacing.md, borderRadius: radius.md, backgroundColor: p.surfaceAlt, gap: spacing.xs }}>
                {header(r)}
                {renderBody(r)}
              </View>
            ))}
          </ScalePressable>
        )}
      />

      {/* Clear of Android's navigation buttons (the app draws edge to edge) */}
      {closed ? (
        <View style={{ padding: spacing.md, paddingBottom: Math.max(insets.bottom, spacing.md), borderTopWidth: 1, borderTopColor: p.border, backgroundColor: p.surfaceAlt, flexDirection: 'row', gap: spacing.sm, alignItems: 'center' }}>
          <Ionicons name="lock-closed-outline" size={20} color={p.textMuted} />
          <MText size="caption" color={p.textMuted} style={{ flex: 1 }}>{t('mob.agClosed')}</MText>
        </View>
      ) : (
      <View style={{ padding: spacing.md, paddingBottom: Math.max(insets.bottom, spacing.md), borderTopWidth: 1, borderTopColor: p.border, backgroundColor: p.surface, gap: spacing.xs }}>
        {replyTo ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
            <MText size="caption" color={p.textMuted} style={{ flex: 1 }}>{t('mob.mmReplyingTo', { name: replyTo.author_name ?? '' })}</MText>
            <ScalePressable accessibilityRole="button" accessibilityLabel={t('common.cancel')} onPress={() => setReplyTo(null)} style={{ minWidth: 48, minHeight: 40, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name="close" size={20} color={p.textMuted} />
            </ScalePressable>
          </View>
        ) : (
          <MText size="micro" color={p.textMuted}>{isAgenda ? t('mob.agSuggestHint') : t('mob.mmCommentHint')}</MText>
        )}
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm }}>
          <TextInput
            value={text}
            onChangeText={setText}
            placeholder={isAgenda ? t('mob.agWriteSuggestion') : t('mob.mmWriteCorrection')}
            placeholderTextColor={p.textSubtle}
            multiline
            maxLength={1000}
            accessibilityLabel={isAgenda ? t('mob.agWriteSuggestion') : t('mob.mmWriteCorrection')}
            style={{ flex: 1, minHeight: 48, maxHeight: 140, borderWidth: 1.5, borderColor: p.borderStrong, borderRadius: radius.md, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, color: p.text, backgroundColor: p.surface, fontSize: typeScale.body, fontFamily: ty.family.regular }}
          />
          <ScalePressable
            accessibilityRole="button"
            accessibilityLabel={t('mob.mmSend')}
            accessibilityState={{ disabled: !text.trim() || sending }}
            disabled={!text.trim() || sending}
            haptic="selection"
            onPress={() => void send()}
            style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: p.primary, alignItems: 'center', justifyContent: 'center', opacity: !text.trim() || sending ? 0.5 : 1 }}
          >
            <Ionicons name="send" size={20} color={p.onPrimary} />
          </ScalePressable>
        </View>
        {text.length > 900 ? <MText size="micro" color={p.textMuted}>{t('mob.mmCharsLeft', { n: 1000 - text.length })}</MText> : null}
      </View>
      )}

      <BottomSheet visible={menu !== null} onClose={() => setMenu(null)} title={t('mob.mmCommentActions')}>
        {menu ? (
          <View style={{ gap: 0 }}>
            {(can?.publish || menu.is_mine || isAgenda) && !menu.deleted && !closed ? (
              <ListRow first icon="arrow-undo-outline" label={t('mob.mmReply')} onPress={() => { setReplyTo(menu); setMenu(null) }} />
            ) : null}
            {isAgenda && canStatus && menu.status === 'open' && !menu.deleted ? (
              <>
                <ListRow icon="checkmark-circle-outline" iconTone="success" label={t('mob.agMarkAdded')} onPress={() => void run(() => minutesApi.addressed(menu.id), t('mob.agMarkedAdded'))} />
                <ListRow icon="bookmark-outline" label={t('mob.agMarkNoted')} onPress={() => void run(() => minutesApi.noted(menu.id), t('mob.agMarkedNoted'))} />
              </>
            ) : null}
            {isAgenda && canStatus && menu.status !== 'open' ? (
              <ListRow icon="refresh-outline" label={t('mob.agUndoStatus')} onPress={() => void run(() => minutesApi.reopen(menu.id), t('mob.mmReopened'))} />
            ) : null}
            {!isAgenda && can?.publish && menu.status === 'open' && !menu.deleted
              ? published.filter((n) => n >= menu.version_no).map((n) => (
                <ListRow key={n} icon="checkmark-circle-outline" iconTone="success" label={t('mob.mmMarkFixedIn', { n })} onPress={() => void run(() => minutesApi.addressed(menu.id, n), t('mob.mmMarkedFixed', { n }))} />
              ))
              : null}
            {!isAgenda && can?.publish && menu.status === 'addressed' ? (
              <ListRow icon="refresh-outline" label={t('mob.mmReopen')} onPress={() => void run(() => minutesApi.reopen(menu.id), t('mob.mmReopened'))} />
            ) : null}
            {can?.moderate && !menu.hidden && !menu.deleted ? (
              <ListRow icon="eye-off-outline" iconTone="danger" label={t('mob.mmHide')} onPress={() => { setHiding(menu); setReason(''); setMenu(null) }} />
            ) : null}
            {canDelete(menu) ? (
              <ListRow icon="trash-outline" iconTone="danger" label={t('mob.mmRemoveMine')} onPress={() => void run(() => minutesApi.removeOwn(menu.id), t('mob.mmRemoved'))} />
            ) : null}
            {!menu.is_mine && !menu.deleted && !can?.moderate ? (
              <ListRow
                icon="flag-outline"
                iconTone="danger"
                label={t('mob.mmReportComment')}
                onPress={() => {
                  const target = menu
                  setMenu(null)
                  Alert.alert(t('mob.mmReportComment'), t('mob.mmReportCommentBody'), [
                    { text: t('common.cancel'), style: 'cancel' },
                    { text: t('mob.mmReportSend'), style: 'destructive', onPress: () => void run(() => minutesApi.report(target.id), t('mob.mmReported')) }
                  ])
                }}
              />
            ) : null}
          </View>
        ) : null}
      </BottomSheet>

      <BottomSheet
        visible={hiding !== null}
        onClose={() => setHiding(null)}
        title={t('mob.mmHideTitle')}
        footer={<Button label={t('mob.mmHide')} variant="danger" disabled={!reason.trim()} onPress={() => { const c = hiding; setHiding(null); if (c) void run(() => minutesApi.hide(c.id, reason.trim()), t('mob.mmHidden')) }} />}
      >
        <MText size="caption" color={p.textMuted} style={{ marginBottom: spacing.md }}>{t('mob.mmHideBody')}</MText>
        <Input label={t('mob.mmReason')} value={reason} onChangeText={setReason} maxLength={300} />
      </BottomSheet>
    </KeyboardAvoidingView>
  )
}

// "7:14 PM" from a server timestamp, on the phone's clock
function formatClock(at: string): string {
  const d = new Date(at)
  if (Number.isNaN(d.getTime())) return ''
  const h = d.getHours()
  return `${h % 12 === 0 ? 12 : h % 12}:${String(d.getMinutes()).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
}
