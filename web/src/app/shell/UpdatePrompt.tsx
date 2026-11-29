import { useEffect } from 'react'
import { toast } from 'sonner'
import { useRegisterSW } from 'virtual:pwa-register/react'
import { useT } from '@/lib/i18n'

// Prompt-mode service worker: never swaps code under a user mid-entry.
export function UpdatePrompt() {
  const { t } = useT()
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker
  } = useRegisterSW({
    onRegisteredSW(_url, registration) {
      if (registration) window.setInterval(() => void registration.update(), 60 * 60 * 1000)
    }
  })

  useEffect(() => {
    if (!needRefresh) return
    toast(t('update.available'), {
      id: 'sw-update',
      duration: Infinity,
      action: { label: t('update.reload'), onClick: () => reloadIntoNewVersion(updateServiceWorker) },
      onDismiss: () => setNeedRefresh(false)
    })
  }, [needRefresh, setNeedRefresh, t, updateServiceWorker])

  return null
}

// Reload is the whole point of the button. vite-plugin-pwa reloads only when
// workbox reports the new worker as its own update; a version found more than
// a minute after the page opened (the hourly check, or a tab left open across
// a deploy) counts as "external", and then nothing reloaded (29 Nov 2026).
// So: tell the waiting worker to take over, reload as soon as it controls the
// page, and reload anyway after a few seconds.
function reloadIntoNewVersion(updateServiceWorker: (reload?: boolean) => Promise<void>) {
  let done = false
  const reload = () => {
    if (done) return
    done = true
    window.location.reload()
  }
  navigator.serviceWorker?.addEventListener('controllerchange', reload, { once: true })
  window.setTimeout(reload, 4000)
  void updateServiceWorker(true).catch(reload)
  // And straight to whichever worker is waiting now, in case it is not the
  // one workbox was told about (a second deploy while this tab was open)
  void navigator.serviceWorker
    ?.getRegistration()
    .then((r) => r?.waiting?.postMessage({ type: 'SKIP_WAITING' }))
    .catch(() => undefined)
}
