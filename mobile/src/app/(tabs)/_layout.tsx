import React, { useEffect } from 'react'
import { Tabs, useRouter } from 'expo-router'
import { useT } from '../../i18n'
import { usePalette } from '../../theme'
import { useType } from '../../typography'
import { useAuth } from '../../auth/AuthContext'
import { getNotifications, onPushOpen, registerPushToken, type PushData } from '../../lib/push'
import { useAnnouncements } from '../../api/hooks'
import { useNoticesSeen } from '../../lib/noticesSeen'
import { TabBar } from '../../ui/TabBar'
import { openStore } from '../../lib/appUpdate'

export default function TabsLayout(): React.ReactElement {
  const { t } = useT()
  const p = usePalette()
  const ty = useType()
  const router = useRouter()
  const { activeProfile, profiles, switchProfile } = useAuth()

  // Unread badge: announcements above the per-samithi seen watermark.
  // The query is shared with Home/Notices via React Query, so this adds no
  // extra network traffic.
  const notices = useAnnouncements()
  const { seenId } = useNoticesSeen()
  const unread = seenId === null || !notices.data ? 0 : notices.data.filter((n) => n.id > seenId).length

  useEffect(() => {
    // Signed-in shell mounted (or samithi switched): register this device for
    // push with the active samithi (no-ops in Expo Go / simulator) and route
    // notification taps to the Notices tab.
    registerPushToken()
    // One routing for a tapped notification, from the phone's notification
    // listener or the website's service worker (WEB-PUSH-7)
    const open = (data: PushData): void => {
      const id = Number(data.id)
      // "Please update eSamithi" (scripts/announceAppVersion.js): straight to Play
      if (data.type === 'app_update') { void openStore(); return }
      // Meeting minutes pushes name their society (§7.5): switch to it first,
      // then open the report. A society this phone doesn't have stays put.
      // Agenda pushes too (docs/MEETING-AGENDAS-REQUIREMENTS.md §7.7)
      const agendaPush = data.type === 'agenda' || data.type === 'agenda_reminder' || data.type === 'agenda_comment' || data.type === 'agenda_secretary'
      if (agendaPush) {
        const reportId = Number(data.report_id)
        const toComments = data.type === 'agenda_comment' || data.type === 'agenda_secretary'
        const go = (): void => {
          if (Number.isFinite(reportId) && reportId > 0) router.push(toComments ? `/meeting-records/${reportId}/comments` : `/meeting-records/${reportId}`)
          else router.push({ pathname: '/meeting-records', params: { category: 'agenda' } })
        }
        if (data.sam && data.sam !== activeProfile?.slug && profiles.some((pr) => pr.slug === data.sam)) {
          switchProfile(data.sam).then(go).catch(() => {})
        } else go()
        return
      }
      if (data.type === 'minutes' || data.type === 'minutes_comment' || data.type === 'minutes_secretary') {
        const reportId = Number(data.report_id)
        const go = (): void => {
          if (data.type === 'minutes_secretary') router.push('/meeting-records/secretary')
          else if (Number.isFinite(reportId) && reportId > 0) router.push(data.type === 'minutes_comment' ? `/meeting-records/${reportId}/comments` : `/meeting-records/${reportId}`)
          else router.push('/meeting-records')
        }
        if (data.sam && data.sam !== activeProfile?.slug && profiles.some((pr) => pr.slug === data.sam)) {
          switchProfile(data.sam).then(go).catch(() => {})
        } else go()
        return
      }
      // "Your loan was increased": open that loan, in its own society
      if (data.type === 'loan_topup') {
        const loanId = Number(data.loan_id)
        const go = (): void => {
          if (Number.isFinite(loanId) && loanId > 0) router.push(`/loan/${loanId}`)
          else router.push('/(tabs)/money')
        }
        if (data.sam && data.sam !== activeProfile?.slug && profiles.some((pr) => pr.slug === data.sam)) {
          switchProfile(data.sam).then(go).catch(() => {})
        } else go()
        return
      }
      // "You are now Treasurer" (OFFICER-ROLES §9): open the Officer hub,
      // in the society that gave the role
      if (data.type === 'officer_role') {
        const go = (): void => { router.push('/officer') }
        if (data.sam && data.sam !== activeProfile?.slug && profiles.some((pr) => pr.slug === data.sam)) {
          switchProfile(data.sam).then(go).catch(() => {})
        } else go()
        return
      }
      if (data.type === 'announcement' && Number.isFinite(id) && id > 0) router.push(`/notice/${id}`)
      else router.push('/(tabs)/notices')
    }
    const offWeb = onPushOpen(open)
    const Notifications = getNotifications()
    if (!Notifications) return offWeb
    const sub = Notifications.addNotificationResponseReceivedListener((response) => {
      open((response?.notification?.request?.content?.data ?? {}) as PushData)
    })
    return () => { sub.remove(); offWeb() }
  }, [router, activeProfile?.slug, profiles, switchProfile])

  return (
    <Tabs
      tabBar={(props) => <TabBar {...props} />}
      screenOptions={{
        // Tab screens draw their own large title in the page (redesign §5)
        headerShown: false,
        headerStyle: { backgroundColor: p.surface },
        headerTintColor: p.text,
        headerShadowVisible: false,
        headerTitleStyle: { fontFamily: ty.family.bold, fontSize: 18 },
        sceneStyle: { backgroundColor: p.bg }
      }}
    >
      <Tabs.Screen name="index" options={{ title: t('mob.tabHome') }} />
      <Tabs.Screen name="money" options={{ title: t('mob.tabMoney') }} />
      <Tabs.Screen
        name="notices"
        options={{ title: t('mob.tabNotices'), tabBarBadge: unread > 0 ? (unread > 9 ? '9+' : String(unread)) : undefined }}
      />
      <Tabs.Screen name="puruka" options={{ title: t('mob.tabPuruka') }} />
      <Tabs.Screen name="me" options={{ title: t('mob.tabMe') }} />
    </Tabs>
  )
}
