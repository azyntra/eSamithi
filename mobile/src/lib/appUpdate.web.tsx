import React, { useEffect, useState } from 'react'
import { Text, View } from 'react-native'
import { useT } from '../i18n'
import { spacing, type as typeScale, usePalette } from '../theme'
import { useType } from '../typography'
import { Button } from '../ui'
import { BottomSheet } from '../ui/v2'

// The iPhone website (docs/MEMBER-PWA-REQUIREMENTS.md §7.2). There is no Play
// Store: the service worker written by scripts/build-member-web.mjs installs a
// new version in the background, and this offers "Reload" (WEB-UPD-1). The
// reload is the one fixed in the office app on 29 Nov: tell the waiting worker
// to take over, reload when it does, and reload anyway after 4 seconds.

const BASE = process.env.EXPO_PUBLIC_WEB_BASE ?? ''
const BUILD = process.env.EXPO_PUBLIC_WEB_BUILD ?? ''

export async function openStore(): Promise<void> {
  // iPhones have no Play Store; an `app_update` push never reaches the website
}

function reloadInto(worker: ServiceWorker): void {
  let done = false
  const go = (): void => {
    if (done) return
    done = true
    window.location.reload()
  }
  navigator.serviceWorker.addEventListener('controllerchange', go)
  worker.postMessage({ type: 'SKIP_WAITING' })
  setTimeout(go, 4000)
}

export function AppUpdatePrompt(): React.ReactElement | null {
  const { t } = useT()
  const p = usePalette()
  const ty = useType()
  const [waiting, setWaiting] = useState<ServiceWorker | null>(null)

  useEffect(() => {
    // Only a built site has a worker (local development has none)
    if (!BUILD || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return
    let reg: ServiceWorkerRegistration | undefined
    const offer = (w: ServiceWorker | null | undefined): void => {
      if (w && navigator.serviceWorker.controller) setWaiting(w)
    }
    navigator.serviceWorker
      .register(`${BASE}/sw.js`, { scope: `${BASE}/` })
      .then((r) => {
        reg = r
        offer(r.waiting)
        r.addEventListener('updatefound', () => {
          const w = r.installing
          w?.addEventListener('statechange', () => { if (w.state === 'installed') offer(w) })
        })
      })
      .catch(() => {})
    // A Home Screen app can stay open for days: look again whenever it comes back
    const onVisible = (): void => {
      if (document.visibilityState === 'visible') reg?.update().catch(() => {})
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [])

  if (!waiting) return null

  return (
    <BottomSheet
      visible
      onClose={() => setWaiting(null)}
      title={t('mob.updTitle')}
      footer={
        <View style={{ gap: spacing.sm }}>
          <Button label={t('mob.updReload')} icon="refresh" onPress={() => reloadInto(waiting)} />
          <Button label={t('mob.updLater')} variant="secondary" onPress={() => setWaiting(null)} />
        </View>
      }
    >
      <Text style={{ color: p.text, fontSize: typeScale.body, fontFamily: ty.family.regular, lineHeight: ty.lh(typeScale.body) }}>
        {t('mob.updWebBody')}
      </Text>
    </BottomSheet>
  )
}
