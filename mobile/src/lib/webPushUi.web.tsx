import React, { useCallback, useEffect, useState } from 'react'
import { Switch, Text, View } from 'react-native'
import { useRouter } from 'expo-router'
import Ionicons from '@expo/vector-icons/Ionicons'
import * as SecureStore from './storage'
import { disableWebPush, enableWebPush, webPushState, type WebPushState } from './push.web'
import { useT } from '../i18n'
import { spacing, type as typeScale, usePalette } from '../theme'
import { useType } from '../typography'
import { Button, Card, ScalePressable, useToast } from '../ui'

// Notifications on the iPhone website (docs/MEMBER-PWA-REQUIREMENTS.md §5.2,
// WEB-PUSH-5/6): a switch in Me and a one-time card on Home. Permission is
// asked only when the member taps; a refusal leaves Notices exactly as it is.

const CARD_SEEN = 'esamithi.notifCardSeen'

function useWebPush(): { state: WebPushState | null; busy: boolean; turnOn: () => Promise<void>; turnOff: () => Promise<void> } {
  const { t } = useT()
  const toast = useToast()
  const [state, setState] = useState<WebPushState | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { webPushState().then(setState).catch(() => setState('unsupported')) }, [])
  const turnOn = useCallback(async () => {
    setBusy(true)
    try {
      const next = await enableWebPush()
      setState(next)
      if (next === 'blocked' || next === 'off') toast.show('info', t('mob.notifRefused'))
    } catch {
      toast.show('error', t('mob.notifFailed'))
    } finally {
      setBusy(false)
    }
  }, [t, toast])
  const turnOff = useCallback(async () => {
    setBusy(true)
    await disableWebPush().catch(() => {})
    setState('off')
    setBusy(false)
  }, [])
  return { state, busy, turnOn, turnOff }
}

export function NotificationsRow(): React.ReactElement | null {
  const { t } = useT()
  const p = usePalette()
  const ty = useType()
  const router = useRouter()
  const { state, busy, turnOn, turnOff } = useWebPush()
  if (!state || state === 'unsupported') return null

  const hint =
    state === 'install-first' ? t('mob.notifInstallFirst')
    : state === 'blocked' ? t('mob.notifBlocked')
    : t('mob.notifHint')
  const row = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginTop: spacing.lg, paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: p.border }}>
      <Ionicons name="notifications-outline" size={24} color={p.primary} />
      <View style={{ flex: 1 }}>
        <Text style={{ color: p.text, fontSize: typeScale.body, fontFamily: ty.family.semibold, lineHeight: ty.lh(typeScale.body) }}>{t('mob.notifTitle')}</Text>
        <Text style={{ color: p.textMuted, fontSize: typeScale.micro, fontFamily: ty.family.regular, lineHeight: ty.lh(typeScale.micro) }}>{hint}</Text>
      </View>
      {state === 'on' || state === 'off' ? (
        <Switch
          value={state === 'on'}
          disabled={busy}
          onValueChange={(v) => { void (v ? turnOn() : turnOff()) }}
          trackColor={{ true: p.primary }}
          accessibilityLabel={t('mob.notifTitle')}
        />
      ) : state === 'install-first' ? (
        <Ionicons name="chevron-forward" size={20} color={p.textMuted} />
      ) : null}
    </View>
  )
  return state === 'install-first'
    ? <ScalePressable accessibilityRole="button" onPress={() => router.push('/install')}>{row}</ScalePressable>
    : row
}

export function NotificationsCard(): React.ReactElement | null {
  const { t } = useT()
  const p = usePalette()
  const ty = useType()
  const { state, busy, turnOn } = useWebPush()
  const [hidden, setHidden] = useState(true)
  useEffect(() => {
    SecureStore.getItemAsync(CARD_SEEN).then((v) => setHidden(v === '1')).catch(() => {})
  }, [])
  if (hidden || state !== 'off') return null
  const dismiss = (): void => {
    setHidden(true)
    SecureStore.setItemAsync(CARD_SEEN, '1').catch(() => {})
  }
  return (
    <Card style={{ marginTop: spacing.lg }}>
      <View style={{ flexDirection: 'row', gap: spacing.md, alignItems: 'flex-start' }}>
        <Ionicons name="notifications-outline" size={24} color={p.primary} />
        <View style={{ flex: 1 }}>
          <Text style={{ color: p.text, fontSize: typeScale.body, fontFamily: ty.family.semibold, lineHeight: ty.lh(typeScale.body) }}>{t('mob.notifCardTitle')}</Text>
          <Text style={{ color: p.textMuted, fontSize: typeScale.caption, fontFamily: ty.family.regular, lineHeight: ty.lh(typeScale.caption), marginTop: 2 }}>{t('mob.notifCardBody')}</Text>
        </View>
      </View>
      <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md }}>
        <View style={{ flex: 1 }}><Button label={t('mob.notifNotNow')} variant="secondary" onPress={dismiss} /></View>
        <View style={{ flex: 1 }}><Button label={t('mob.notifTurnOn')} loading={busy} onPress={() => { void turnOn().then(dismiss) }} /></View>
      </View>
    </Card>
  )
}
