import React from 'react'
import { Text, View } from 'react-native'
import Ionicons from '@expo/vector-icons/Ionicons'
import { useT } from '../i18n'
import { radius, spacing, type as typeScale, usePalette } from '../theme'
import { useType } from '../typography'
import { ScalePressable } from './pressable'

// The Officer card on Home (OFFICER-ROLES §6.1): one teal door into the
// Officer hub, shown only to members who have at least one officer tool.
export function OfficerCard({ roleNames, toolCount, onPress }: { roleNames: string; toolCount: number; onPress: () => void }): React.ReactElement {
  const { t } = useT()
  const p = usePalette()
  const ty = useType()
  return (
    <ScalePressable
      accessibilityRole="button"
      accessibilityLabel={`${t('mob.offCardTitle')}, ${roleNames}`}
      accessibilityHint={t('mob.offCardHint')}
      haptic="selection"
      onPress={onPress}
      style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginTop: spacing.lg, padding: spacing.lg, borderRadius: radius.lg, backgroundColor: p.officer, minHeight: 72 }}
    >
      <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: p.onOfficer, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name="briefcase" size={22} color={p.officer} />
      </View>
      <View style={{ flex: 1 }}>
        <Text numberOfLines={1} style={{ color: p.onOfficerMuted, fontSize: typeScale.micro, fontFamily: ty.family.semibold, lineHeight: ty.lh(typeScale.micro) }}>
          {t('mob.offCardTitle')}
        </Text>
        <Text numberOfLines={2} style={{ color: p.onOfficer, fontSize: typeScale.body, fontFamily: ty.family.bold, lineHeight: ty.lh(typeScale.body) }}>
          {roleNames}
        </Text>
        <Text style={{ color: p.onOfficerMuted, fontSize: typeScale.caption, fontFamily: ty.family.regular, lineHeight: ty.lh(typeScale.caption) }}>
          {toolCount === 1 ? t('mob.offCardTool1') : t('mob.offCardTools', { n: toolCount })}
        </Text>
      </View>
      <Ionicons name="chevron-forward" size={22} color={p.onOfficer} />
    </ScalePressable>
  )
}
