import type { Ionicons } from '@expo/vector-icons'
import type { Href } from 'expo-router'
import { useProfile, type Profile } from '../api/hooks'
import { useT, type TranslationKey } from '../i18n'

// The Officer hub's view of who this member is as an officer
// (docs/OFFICER-ROLES-REQUIREMENTS.md §6). The server decides everything:
// this only chooses which doors to show. A tool appears only when the app
// knows how to open it, so a role whose tools arrive in a later release never
// leads to an empty screen.

export interface OfficerTool {
  key: string
  href: Href
  icon: keyof typeof Ionicons.glyphMap
  label: TranslationKey
}

// In the order the hub shows them. A tool comes either from an old profile
// permission (attendance, minutes: those already include the role-based
// grants and the society's own switches) or from a role permission, which the
// server only sends while the society's Officer tools switch is on.
const TOOLS: Array<OfficerTool & { permission?: string; officer?: string }> = [
  { key: 'attendance', permission: 'attendance', href: '/attendance', icon: 'scan-outline', label: 'mob.offToolAttendance' },
  { key: 'minutes', permission: 'minutes', href: '/meeting-records/secretary', icon: 'book-outline', label: 'mob.offToolMinutes' },
  { key: 'members', officer: 'members.view', href: '/officer/members', icon: 'people-outline', label: 'mob.offToolMembers' },
  { key: 'loans', officer: 'loans.view', href: '/officer/loans', icon: 'cash-outline', label: 'mob.offToolLoans' },
  { key: 'money', officer: 'money.view', href: '/officer/money', icon: 'wallet-outline', label: 'mob.offToolMoney' },
  { key: 'reports', officer: 'reports.view', href: '/officer/reports', icon: 'document-text-outline', label: 'mob.offToolReports' },
  { key: 'puruka', officer: 'puruka.moderate', href: '/officer/puruka', icon: 'storefront-outline', label: 'mob.offToolPuruka' }
]

// The two tools every older build already had; anything else means the
// member acts through a role, so "My activity" is worth offering
const LEGACY = new Set(['attendance.mark', 'minutes.manage'])

export function officerTools(profile: Profile | undefined): OfficerTool[] {
  const have = new Set(profile?.permissions ?? [])
  const role = new Set(profile?.officer_permissions ?? [])
  const tools: OfficerTool[] = TOOLS.filter((tool) => (tool.permission ? have.has(tool.permission) : role.has(tool.officer!)))
  if ([...role].some((perm) => !LEGACY.has(perm))) {
    tools.push({ key: 'activity', href: '/officer/activity', icon: 'time-outline', label: 'mob.offToolActivity' })
  }
  return tools
}

export function useOfficer(): { isOfficer: boolean; tools: OfficerTool[]; roleNames: string; profile: Profile | undefined } {
  const { t, lang } = useT()
  const profile = useProfile().data
  const tools = officerTools(profile)
  const names = (profile?.roles ?? []).map((r) => (lang === 'si' ? r.name_si : r.name_en))
  return {
    isOfficer: tools.length > 0,
    tools,
    roleNames: names.length ? names.join(' · ') : t('mob.offOfficer'),
    profile
  }
}
