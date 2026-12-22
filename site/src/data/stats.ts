// The numbers in the home page's "eSamithi today" band (spec decision D5).
// Owner-approved figures only: change them when the owner gives new ones,
// never from a guess. Rounded totals, never a society's name.
export const STATS = {
  // Shown as "As of December 2026"; update together with the figures
  asOf: '2026-12',
  figures: [
    { value: 15, plus: false }, // samithis (owner, 18 Dec 2026)
    { value: 2000, plus: true }, // members (owner, 18 Dec 2026)
    { value: 2, plus: false }, // languages: Sinhala and English
    { value: 4, plus: false } // ways to use it: browser, desktop, Android, iPhone
  ]
} as const
