import React, { useEffect, useState } from 'react'
import { Linking, Text, View } from 'react-native'
import Ionicons from '@expo/vector-icons/Ionicons'
import * as SecureStore from './storage'
import { useT } from '../i18n'
import { radius, spacing, type as typeScale, usePalette } from '../theme'
import { useType } from '../typography'
import { Button } from '../ui'
import { BottomSheet } from '../ui/v2'

// Installing the website on an iPhone (docs/MEMBER-PWA-REQUIREMENTS.md §7.1).
// WEB-INST-1: Safari on an iPhone shows the three steps once; the Me tab keeps
// an "Add to Home Screen" item until it is installed. WEB-INST-2: an Android
// browser gets a pointer to the Play Store app instead.

const SEEN_KEY = 'esamithi.installSeen'
const PLAY_URL = 'https://play.google.com/store/apps/details?id=lk.esamithi.member'

function device(): { ios: boolean; android: boolean; standalone: boolean } {
  if (typeof navigator === 'undefined') return { ios: false, android: false, standalone: true }
  const ua = navigator.userAgent
  // iPadOS reports itself as a Mac; a touch screen gives it away
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)
  const standalone =
    (navigator as Navigator & { standalone?: boolean }).standalone === true ||
    (typeof window !== 'undefined' && window.matchMedia?.('(display-mode: standalone)').matches === true)
  return { ios, android: /Android/.test(ua), standalone }
}

export const SHOW_INSTALL_ITEM = !device().standalone

export function InstallSteps(): React.ReactElement {
  const { t } = useT()
  const p = usePalette()
  const ty = useType()
  const { android } = device()

  if (android) {
    return (
      <View style={{ gap: spacing.md }}>
        <Text style={{ color: p.text, fontSize: typeScale.body, fontFamily: ty.family.regular, lineHeight: ty.lh(typeScale.body) }}>{t('mob.installAndroid')}</Text>
        <Button label={t('mob.installPlay')} icon="logo-google-playstore" onPress={() => { Linking.openURL(PLAY_URL).catch(() => {}) }} />
      </View>
    )
  }

  const steps: Array<{ icon: React.ComponentProps<typeof Ionicons>['name']; text: string }> = [
    { icon: 'share-outline', text: t('mob.installStep1') },
    { icon: 'add-circle-outline', text: t('mob.installStep2') },
    { icon: 'checkmark-circle-outline', text: t('mob.installStep3') }
  ]
  return (
    <View style={{ gap: spacing.md }}>
      <Text style={{ color: p.textMuted, fontSize: typeScale.body, fontFamily: ty.family.regular, lineHeight: ty.lh(typeScale.body) }}>{t('mob.installIntro')}</Text>
      {steps.map((s, i) => (
        <View key={s.icon} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
          <View style={{ width: 44, height: 44, borderRadius: radius.pill, backgroundColor: p.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name={s.icon} size={22} color={p.primary} />
          </View>
          <Text style={{ flex: 1, color: p.text, fontSize: typeScale.body, fontFamily: ty.family.semibold, lineHeight: ty.lh(typeScale.body) }}>
            {`${i + 1}. ${s.text}`}
          </Text>
        </View>
      ))}
    </View>
  )
}

export function InstallPrompt(): React.ReactElement | null {
  const { t } = useT()
  const [show, setShow] = useState(false)

  useEffect(() => {
    const d = device()
    if (d.standalone || (!d.ios && !d.android)) return
    SecureStore.getItemAsync(SEEN_KEY).then((v) => { if (v !== '1') setShow(true) }).catch(() => {})
  }, [])

  if (!show) return null
  const close = (): void => {
    setShow(false)
    SecureStore.setItemAsync(SEEN_KEY, '1').catch(() => {})
  }
  return (
    <BottomSheet
      visible
      onClose={close}
      title={t('mob.installTitle')}
      footer={<Button label={t('mob.installOk')} onPress={close} />}
    >
      <InstallSteps />
    </BottomSheet>
  )
}
