import React, { useState } from 'react'
import { Alert, Text, View } from 'react-native'
import { useRouter } from 'expo-router'
import { useT, type TranslationKey } from '../../i18n'
import { spacing, type as typeScale, usePalette } from '../../theme'
import { useType } from '../../typography'
import { usePurukaModerate, usePurukaModeration, type PurukaModList, type PurukaModPost } from '../../api/officer'
import { formatDate } from '../../lib/date'
import { EmptyState, ErrorView, ListRow, ListScreen, SegmentedTabs, SkeletonCards, useListCardEdge, useToast } from '../../ui'

// Puruka (OFFICER-ROLES §6.11, puruka.moderate): posts members reported, and
// posts taken down. Tap a post to open it, take it down or bring it back —
// the same as Message Portal → Puruka in the office. Reporters are not named.
export default function OfficerPuruka(): React.ReactElement {
  const { t } = useT()
  const p = usePalette()
  const ty = useType()
  const router = useRouter()
  const toast = useToast()
  const edge = useListCardEdge()
  const [list, setList] = useState<PurukaModList>('reported')
  const posts = usePurukaModeration(list)
  const moderate = usePurukaModerate()

  const header = (
    <View style={{ marginBottom: spacing.md, gap: spacing.md }}>
      <SegmentedTabs<PurukaModList>
        options={[
          { value: 'reported', label: t('mob.offPurukaReported') },
          { value: 'removed', label: t('mob.offPurukaRemoved') }
        ]}
        value={list}
        onChange={setList}
      />
      {list === 'reported' ? (
        <Text style={{ color: p.textMuted, fontSize: typeScale.caption, fontFamily: ty.family.regular, lineHeight: ty.lh(typeScale.caption) }}>
          {t('mob.offPurukaHint')}
        </Text>
      ) : null}
    </View>
  )

  if (posts.isPending) return <ListScreen data={[]} keyExtractor={() => ''} renderItem={() => <View />} header={header} empty={<SkeletonCards cards={3} />} />
  if (posts.isError && !posts.data) {
    return <ListScreen data={[]} keyExtractor={() => ''} renderItem={() => <View />} header={header} empty={<ErrorView onRetry={() => posts.refetch()} />} />
  }
  const rows = posts.data!.posts

  const run = (post: PurukaModPost, verb: 'remove' | 'restore'): void => {
    Alert.alert('', t(verb === 'remove' ? 'mob.offPurukaRemoveAsk' : 'mob.offPurukaRestoreAsk', { title: post.title }), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t(verb === 'remove' ? 'mob.offPurukaRemove' : 'mob.offPurukaRestore'),
        style: verb === 'remove' ? 'destructive' : 'default',
        onPress: () => {
          moderate.mutate({ id: post.id, verb }, {
            onSuccess: () => toast.show('success', t('mob.offPurukaDone')),
            onError: () => toast.show('error', t('mob.offPurukaFail'))
          })
        }
      }
    ])
  }

  const open = (post: PurukaModPost): void => {
    if (post.status === 'Removed') return run(post, 'restore')
    Alert.alert(post.title, undefined, [
      { text: t('mob.offPurukaView'), onPress: () => router.push({ pathname: '/puruka/[id]', params: { id: String(post.id) } }) },
      { text: t('mob.offPurukaRemove'), style: 'destructive', onPress: () => run(post, 'remove') },
      { text: t('common.cancel'), style: 'cancel' }
    ])
  }

  // Members pick a reason from a fixed list; show it in the reader's language
  const REASONS: Record<string, TranslationKey> = { 'Not genuine': 'mob.pkReportFake', 'Already sold': 'mob.pkReportSold', Inappropriate: 'mob.pkReportBad' }
  const sub = (post: PurukaModPost): string => {
    const who = `${post.seller_name} · ${post.seller_society_id} · ${formatDate(String(post.created_at).slice(0, 10))}`
    if (list === 'removed') return who
    const count = post.report_count === 1 ? t('mob.offPurukaReportsOne') : t('mob.offPurukaReports', { n: post.report_count })
    const reasons = [...new Set(post.reasons)].map((r) => (REASONS[r] ? t(REASONS[r]) : r))
    return `${who}\n${count} · ${reasons.length ? reasons.join(', ') : t('mob.offPurukaNoReason')}`
  }

  return (
    <ListScreen<PurukaModPost>
      data={rows}
      keyExtractor={(post) => String(post.id)}
      header={header}
      empty={<EmptyState icon="storefront-outline" text={t(list === 'removed' ? 'mob.offPurukaNoRemoved' : 'mob.offPurukaNoReported')} />}
      refreshing={posts.isRefetching}
      onRefresh={() => posts.refetch()}
      renderItem={(post, i) => (
        <View style={edge(i === 0, i === rows.length - 1)}>
          <ListRow
            first={i === 0}
            icon={list === 'removed' ? 'eye-off-outline' : 'flag-outline'}
            iconTone={list === 'removed' ? 'warning' : 'danger'}
            label={post.title}
            sublabel={sub(post)}
            onPress={() => open(post)}
          />
        </View>
      )}
    />
  )
}
