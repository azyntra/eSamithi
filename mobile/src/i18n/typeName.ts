import type { TranslationKey } from './en'

// The income and expense types every society starts with are stored by their
// English names. They are shown in the member's language here, at display
// time; a type the society renamed or added itself keeps its own words. Same
// list as the office web (web/src/lib/i18n/typeName.ts).
const TYPE_KEY = new Map<string, TranslationKey>([
  ['Membership Fee', 'tname.membershipFee'],
  ['Entrance Fee', 'tname.entranceFee'],
  ['Fine', 'tname.fine'],
  ['Funeral Food Collection', 'tname.funeralFood'],
  ['Bank Interest', 'tname.bankInterest'],
  ['Building Income', 'tname.buildingIncome'],
  ['Asset Income', 'tname.assetIncome'],
  ['Other Income', 'tname.otherIncome'],
  ['Loan Interest', 'tname.loanInterest'],
  ['Loan Fine', 'tname.loanFine'],
  ['Funeral Benefit', 'tname.funeralBenefit'],
  ['Mother-in-Law / Father-in-Law Funeral Benefit', 'tname.inlawFuneralBenefit'],
  ['Hospital Assistance', 'tname.hospitalAssistance'],
  ['Grade 5 Scholarship Benefit', 'tname.grade5Scholarship'],
  ['Year-End Bonus', 'tname.yearEndBonus'],
  ['Bills & Operational Expenses', 'tname.billsOperational'],
  ['Other Expense', 'tname.otherExpense']
])

/** An income or expense type's name in the member's language */
export function typeName(name: string | null | undefined, t: (key: TranslationKey) => string): string {
  const key = name ? TYPE_KEY.get(name) : undefined
  return key ? t(key) : (name ?? '')
}
