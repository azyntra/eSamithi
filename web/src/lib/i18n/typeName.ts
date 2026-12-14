import { currentLang, translate, type Lang, type TranslationKey } from './index'

// The income and expense types every society starts with are stored by their
// English names. They are shown in the reader's language
// here, at display time; nothing stored changes. Matching on the original name
// means a type the society has renamed, or added itself, keeps its own words.
const TYPE_KEY: Record<string, TranslationKey> = {
  'Membership Fee': 'tname.membershipFee',
  'Entrance Fee': 'tname.entranceFee',
  Fine: 'tname.fine',
  'Funeral Food Collection': 'tname.funeralFood',
  'Bank Interest': 'tname.bankInterest',
  'Building Income': 'tname.buildingIncome',
  'Asset Income': 'tname.assetIncome',
  'Other Income': 'tname.otherIncome',
  'Loan Interest': 'tname.loanInterest',
  'Loan Fine': 'tname.loanFine',
  'Funeral Benefit': 'tname.funeralBenefit',
  'Mother-in-Law / Father-in-Law Funeral Benefit': 'tname.inlawFuneralBenefit',
  'Hospital Assistance': 'tname.hospitalAssistance',
  'Grade 5 Scholarship Benefit': 'tname.grade5Scholarship',
  'Year-End Bonus': 'tname.yearEndBonus',
  'Bills & Operational Expenses': 'tname.billsOperational',
  'Other Expense': 'tname.otherExpense'
}

// Income category groups: the built-in types' own, and the ones offered when
// the office adds a type
const GROUP_KEY: Record<string, TranslationKey> = {
  Fees: 'tgroup.fees',
  Fines: 'tgroup.fines',
  Funeral: 'tgroup.funeral',
  Interest: 'tgroup.interest',
  Building: 'tgroup.building',
  Assets: 'tgroup.assets',
  Other: 'tgroup.other',
  Loans: 'tgroup.loans',
  Subscription: 'tgroup.subscription',
  Fine: 'tgroup.fine',
  Loan: 'tgroup.loan',
  Investment: 'tgroup.investment',
  Donation: 'tgroup.donation',
  Rental: 'tgroup.rental'
}

const named = (keys: Record<string, TranslationKey>, name: string | null | undefined, lang: Lang): string => {
  if (!name) return ''
  return Object.hasOwn(keys, name) ? translate(lang, keys[name]!) : name
}

/** An income or expense type's name in the reader's language */
export const typeName = (name: string | null | undefined, lang: Lang = currentLang()): string => named(TYPE_KEY, name, lang)
/** An income type's category group in the reader's language */
export const groupName = (name: string | null | undefined, lang: Lang = currentLang()): string => named(GROUP_KEY, name, lang)
