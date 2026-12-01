import React from 'react'
import { Screen } from '../ui'
import { InstallSteps } from '../lib/install'

// Me → "Add to Home Screen" on the iPhone website (WEB-INST-1). The steps live
// in lib/install.web.tsx; the Android app never links here.
export default function InstallScreen(): React.ReactElement {
  return <Screen><InstallSteps /></Screen>
}
