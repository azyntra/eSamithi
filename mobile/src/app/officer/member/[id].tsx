import React from 'react'
import { Linking, Text, View } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useT } from '../../../i18n'
import { spacing, type as typeScale, usePalette } from '../../../theme'
import { useType } from '../../../typography'
import { useOfficerMember } from '../../../api/officer'
import { formatDate } from '../../../lib/date'
import { formatCurrency } from '../../../lib/money'
import { typeName } from '../../../i18n/typeName'
import { Button, DetailRow, ErrorView, ListRow, MemberHeader, Screen, SectionTitle, SkeletonCards, StaleBanner, useCardStyle } from '../../../ui'

// The member sheet, officer view (OFFICER-ROLES §6.3): who they are, how to
// reach them (members.contact) and what is due (members.money). Read-only in
// release O2; Collect and Loan repayment buttons arrive with O4.
export default function OfficerMemberSheet(): React.ReactElement {
  const { t } = useT()
  const p = usePalette()
  const ty = useType()
  const card = useCardStyle()
  const router = useRouter()
  const { id } = useLocalSearchParams<{ id: string }>()
  const sheet = useOfficerMember(parseInt(id ?? '0', 10))

  if (sheet.isPending) return <Screen><SkeletonCards cards={3} /></Screen>
  if (sheet.isError && !sheet.data) {
    return (
      <Screen refreshing={sheet.isRefetching} onRefresh={() => sheet.refetch()}>
        <ErrorView onRetry={() => sheet.refetch()} />
      </Screen>
    )
  }
  const d = sheet.data!
  const phone = d.phone?.replace(/\s/g, '') || null
  // Sri Lankan mobile numbers start 07…; WhatsApp wants the country code
  const whatsapp = phone && /^0\d{9}$/.test(phone) ? `https://wa.me/94${phone.slice(1)}` : null

  return (
    <Screen refreshing={sheet.isRefetching} onRefresh={() => sheet.refetch()}>
      {sheet.isError && <StaleBanner />}
      <MemberHeader name={d.full_name} sub={`${t('mob.memberNo')} ${d.society_id}`} />

      <View style={[card, { paddingHorizontal: spacing.lg }]}>
        <DetailRow first icon="calendar-outline" label={t('mob.offMemberSince')} value={d.date_of_joining ? formatDate(d.date_of_joining) : null} />
        {d.can.contact ? <DetailRow icon="call-outline" label={t('common.phone')} value={d.phone ?? null} /> : null}
      </View>
      {d.can.contact && phone ? (
        <View style={{ flexDirection: 'row', gap: spacing.md, marginTop: spacing.md }}>
          <View style={{ flex: 1 }}>
            <Button label={t('mob.callShort')} icon="call-outline" onPress={() => { Linking.openURL(`tel:${phone}`).catch(() => {}) }} />
          </View>
          {whatsapp ? (
            <View style={{ flex: 1 }}>
              <Button label="WhatsApp" icon="logo-whatsapp" variant="secondary" onPress={() => { Linking.openURL(whatsapp).catch(() => {}) }} />
            </View>
          ) : null}
        </View>
      ) : null}

      {d.can.money ? (
        <>
          <SectionTitle title={t('mob.offWhatIsDue')} />
          <View style={[card, { paddingHorizontal: spacing.lg }]}>
            {d.membership_fee_paid === false ? (
              <ListRow first icon="alert-circle-outline" iconTone="warning" label={t('mob.offNoFee')} />
            ) : null}
            {(d.loans ?? []).map((l, i) => (
              <ListRow
                key={l.id}
                first={i === 0 && d.membership_fee_paid !== false}
                icon={l.status === 'Overdue' ? 'alert-circle-outline' : 'cash-outline'}
                iconTone={l.status === 'Overdue' ? 'danger' : 'brand'}
                label={formatCurrency(l.principal_owed + l.interest_owed + l.fines_owed)}
                sublabel={t('mob.offLoanSplit', { principal: formatCurrency(l.principal_owed), interest: formatCurrency(l.interest_owed), fines: formatCurrency(l.fines_owed) })}
                onPress={d.can.loans ? () => router.push({ pathname: '/officer/loan/[id]', params: { id: String(l.id) } }) : undefined}
              />
            ))}
            {d.membership_fee_paid !== false && (d.loans ?? []).length === 0 ? (
              <ListRow first icon="checkmark-circle-outline" iconTone="success" label={t('mob.offNothingDue')} />
            ) : null}
          </View>

          <SectionTitle title={t('mob.offLastPayments')} />
          <View style={[card, { paddingHorizontal: spacing.lg }]}>
            {(d.last_payments ?? []).length === 0 ? (
              <Text style={{ color: p.textMuted, fontSize: typeScale.body, fontFamily: ty.family.regular, lineHeight: ty.lh(typeScale.body), textAlign: 'center', paddingVertical: spacing.lg }}>{t('mob.offNoPayments')}</Text>
            ) : (
              (d.last_payments ?? []).map((r, i) => (
                <ListRow key={r.id} first={i === 0} icon="arrow-down-circle-outline" iconTone="success" label={r.type_code === 'loan_repayment' ? t('mob.repayment') : typeName(r.type_name, t)} sublabel={formatDate(r.date)} value={formatCurrency(r.amount)} />
              ))
            )}
          </View>
        </>
      ) : null}
    </Screen>
  )
}
