import { describe, expect, it } from 'vitest'
import { incomeReceiptHtml } from '@/features/ledger/receipts'
import type { IncomeTransaction } from '@/features/ledger/types'
import { groupName, typeName } from './typeName'

// Every type a society starts with, as stored
const BUILT_IN = [
  'Membership Fee', 'Entrance Fee', 'Fine', 'Funeral Food Collection', 'Bank Interest', 'Building Income', 'Asset Income', 'Other Income', 'Loan Interest', 'Loan Fine',
  'Funeral Benefit', 'Mother-in-Law / Father-in-Law Funeral Benefit', 'Hospital Assistance', 'Grade 5 Scholarship Benefit', 'Year-End Bonus', 'Bills & Operational Expenses', 'Other Expense'
]
const GROUPS = ['Fees', 'Fines', 'Funeral', 'Interest', 'Building', 'Assets', 'Other', 'Loans', 'Subscription', 'Fine', 'Loan', 'Investment', 'Donation', 'Rental']

describe('income and expense type names', () => {
  it('reads in Sinhala, and stays exactly as stored in English', () => {
    for (const n of BUILT_IN) {
      expect(typeName(n, 'en')).toBe(n)
      expect(typeName(n, 'si')).toMatch(/[඀-෿]/)
      expect(typeName(n, 'si')).not.toMatch(/[A-Za-z]/)
    }
    for (const g of GROUPS) {
      expect(groupName(g, 'en')).toBe(g)
      expect(groupName(g, 'si')).toMatch(/[඀-෿]/)
    }
  })

  it("keeps a society's own names", () => {
    expect(typeName('Monthly Subscription', 'si')).toBe('Monthly Subscription')
    expect(typeName('මාසික දායක මුදල', 'en')).toBe('මාසික දායක මුදල')
    expect(typeName('constructor', 'si')).toBe('constructor')
    expect(typeName(null, 'si')).toBe('')
  })

  it('prints the receipt in the language in use', () => {
    const tx = { id: 1, date: '2026-12-14', amount: 10000, income_type_name: 'Bank Interest', payment_method: 'Cash' } as IncomeTransaction
    localStorage.setItem('esamithi-lang', 'si')
    expect(incomeReceiptHtml(tx, 'Test')).toContain('බැංකු පොලිය')
    localStorage.setItem('esamithi-lang', 'en')
    expect(incomeReceiptHtml(tx, 'Test')).toContain('Bank Interest')
  })
})
