import React from 'react'
import { useT } from '../i18n'
import { Callout, Screen } from './index'
import type { TranslationKey } from '../i18n'

// A feature the iPhone website doesn't offer yet (docs/MEMBER-PWA-REQUIREMENTS.md
// §11): a clear pointer instead of a half-working screen
export function WebNotYet({ textKey, icon = 'phone-portrait-outline' }: { textKey: TranslationKey; icon?: React.ComponentProps<typeof Callout>['icon'] }): React.ReactElement {
  const { t } = useT()
  return (
    <Screen>
      <Callout icon={icon} tone="brand" text={t(textKey)} />
    </Screen>
  )
}
