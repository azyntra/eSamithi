import React, { useEffect, useState } from 'react'
import { Alert, Text, View, type AlertButton } from 'react-native'
import { useT } from '../i18n'
import { spacing, type as typeScale, usePalette } from '../theme'
import { useType } from '../typography'
import { Button } from '../ui'
import { BottomSheet } from '../ui/v2'

// react-native-web ships Alert.alert as an empty function, so on the iPhone
// website every confirmation silently did nothing: sign out, delete or report
// a Puruka post, report a comment, the Puruka form's checks. This replaces it,
// for the website only, with the app's own bottom sheet: same title, message
// and buttons, and each button's onPress runs exactly as on Android.

interface Pending { title: string; message?: string; buttons: AlertButton[] }

let show: ((a: Pending) => void) | null = null
const early: Pending[] = []

;(Alert as unknown as { alert: (title: string, message?: string, buttons?: AlertButton[]) => void }).alert = (title, message, buttons) => {
  const a: Pending = { title: title ?? '', message: message ?? undefined, buttons: buttons && buttons.length > 0 ? buttons : [{ text: '' }] }
  if (show) show(a)
  else early.push(a)
}

export function AlertHost(): React.ReactElement | null {
  const { t } = useT()
  const p = usePalette()
  const ty = useType()
  const [queue, setQueue] = useState<Pending[]>([])

  useEffect(() => {
    show = (a) => setQueue((q) => [...q, a])
    if (early.length) setQueue((q) => [...q, ...early.splice(0)])
    return () => { show = null }
  }, [])

  const current = queue[0]
  if (!current) return null

  const finish = (button?: AlertButton): void => {
    setQueue((q) => q.slice(1))
    button?.onPress?.()
  }
  // Dismissing the sheet counts as the cancel button, as a tap outside does on Android
  const cancel = current.buttons.find((b) => b.style === 'cancel')
  // Primary actions first, cancel last, as a thumb reaches them
  const ordered = [...current.buttons.filter((b) => b.style !== 'cancel'), ...(cancel ? [cancel] : [])]

  return (
    <BottomSheet
      visible
      onClose={() => finish(cancel)}
      title={current.title || current.message || ''}
      footer={
        <View style={{ gap: spacing.sm }}>
          {ordered.map((b, i) => (
            <Button
              key={`${b.text ?? ''}-${i}`}
              label={b.text || t('mob.alertOk')}
              variant={b.style === 'destructive' ? 'danger' : b.style === 'cancel' || i > 0 ? 'secondary' : 'primary'}
              onPress={() => finish(b)}
            />
          ))}
        </View>
      }
    >
      {current.title && current.message ? (
        <Text style={{ color: p.text, fontSize: typeScale.body, fontFamily: ty.family.regular, lineHeight: ty.lh(typeScale.body) }}>{current.message}</Text>
      ) : null}
    </BottomSheet>
  )
}
