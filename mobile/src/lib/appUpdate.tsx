import React, { useCallback, useEffect, useRef, useState } from 'react'
import { AppState, Linking, Text, View } from 'react-native'
import axios from 'axios'
import Constants from 'expo-constants'
import * as SecureStore from 'expo-secure-store'
import { requireOptionalNativeModule } from 'expo'
import { reportTarget } from '../api/client'
import { useT } from '../i18n'
import { spacing, type as typeScale, usePalette } from '../theme'
import { useType } from '../typography'
import { Button } from '../ui'
import { BottomSheet } from '../ui/v2'

// "A new version is available" (server/lib/appRelease.js). Once the operator
// announces a Play release, a phone on an older build sees this when the app
// opens or comes back to the foreground:
//   below `latest`  → Update / Later (Later waits 3 days for that version)
//   below `minimum` → Update only; the sheet can't be dismissed
// Plain JS and RN's own Modal, so it reaches every installed build over the air.

const PACKAGE = 'lk.esamithi.member'
const SNOOZE_KEY = 'esamithi.appUpdateSnooze'
const SNOOZE_MS = 3 * 24 * 60 * 60 * 1000
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000
const VERSION = /^\d{1,3}\.\d{1,3}\.\d{1,3}$/

type Release = { latest: string | null; minimum: string | null; store_url?: string }
type Prompt = { version: string; required: boolean; storeUrl: string }

// The installed Play build's version. The native constant is the truth; the
// bundle's own config is the fallback (each runtime only receives OTAs built
// for it, so it carries that build's version too).
export function installedVersion(): string | null {
  try {
    const app = requireOptionalNativeModule<{ nativeApplicationVersion?: string | null }>('ExpoApplication')
    const v = app?.nativeApplicationVersion
    if (v && VERSION.test(v)) return v
  } catch {
    // fall through
  }
  const v = Constants.expoConfig?.version
  return v && VERSION.test(v) ? v : null
}

// -1 / 0 / 1; anything that isn't x.y.z sorts oldest
export function compareVersions(a: string | null | undefined, b: string | null | undefined): number {
  const okA = VERSION.test(a ?? '')
  const okB = VERSION.test(b ?? '')
  if (!okA || !okB) return okA === okB ? 0 : okA ? 1 : -1
  const pa = (a as string).split('.').map(Number)
  const pb = (b as string).split('.').map(Number)
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] < pb[i] ? -1 : 1
  return 0
}

export function decidePrompt(installed: string | null, release: Release): { version: string; required: boolean } | null {
  if (!installed) return null
  if (release.minimum && compareVersions(installed, release.minimum) < 0) {
    return { version: release.latest ?? release.minimum, required: true }
  }
  if (release.latest && compareVersions(installed, release.latest) < 0) return { version: release.latest, required: false }
  return null
}

export async function openStore(storeUrl?: string): Promise<void> {
  try {
    await Linking.openURL(`market://details?id=${PACKAGE}`)
  } catch {
    await Linking.openURL(storeUrl ?? `https://play.google.com/store/apps/details?id=${PACKAGE}`).catch(() => {})
  }
}

async function snoozedFor(version: string): Promise<boolean> {
  try {
    const raw = await SecureStore.getItemAsync(SNOOZE_KEY)
    if (!raw) return false
    const s = JSON.parse(raw) as { version?: string; until?: number }
    return s.version === version && typeof s.until === 'number' && s.until > Date.now()
  } catch {
    return false
  }
}

export function AppUpdatePrompt(): React.ReactElement | null {
  const { t } = useT()
  const p = usePalette()
  const ty = useType()
  const [prompt, setPrompt] = useState<Prompt | null>(null)
  const lastCheck = useRef(0)

  const check = useCallback(async () => {
    if (Date.now() - lastCheck.current < CHECK_EVERY_MS) return
    lastCheck.current = Date.now()
    try {
      const res = await axios.get<Release>(`${reportTarget().url}/app-release`, { timeout: 15000 })
      const decided = decidePrompt(installedVersion(), res.data ?? { latest: null, minimum: null })
      if (!decided) { setPrompt(null); return }
      if (!decided.required && (await snoozedFor(decided.version))) return
      setPrompt({ ...decided, storeUrl: res.data.store_url ?? '' })
    } catch {
      // Offline or an older server without the endpoint: try again next time
      lastCheck.current = 0
    }
  }, [])

  useEffect(() => {
    void check()
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') void check() })
    return () => sub.remove()
  }, [check])

  if (!prompt) return null

  const later = (): void => {
    if (prompt.required) return
    SecureStore.setItemAsync(SNOOZE_KEY, JSON.stringify({ version: prompt.version, until: Date.now() + SNOOZE_MS })).catch(() => {})
    setPrompt(null)
  }

  return (
    <BottomSheet
      visible
      onClose={later}
      title={t('mob.updTitle')}
      footer={
        <View style={{ gap: spacing.sm }}>
          <Button label={t('mob.updNow')} icon="logo-google-playstore" onPress={() => { void openStore(prompt.storeUrl) }} />
          {prompt.required ? null : <Button label={t('mob.updLater')} variant="secondary" onPress={later} />}
        </View>
      }
    >
      <Text style={{ color: p.text, fontSize: typeScale.body, fontFamily: ty.family.regular, lineHeight: ty.lh(typeScale.body) }}>
        {t(prompt.required ? 'mob.updBodyRequired' : 'mob.updBody', { version: prompt.version })}
      </Text>
    </BottomSheet>
  )
}
