# eSamithi — Loan Top-up (ණය වැඩි කිරීම) Requirements

**Status:** Decisions answered 13 December 2026; built, not yet released · **First draft:** 10 December 2026
**Owner:** Sachira · **Applies to:** `server/` (API and loan engine), `web/` (office web app and the desktop shell that loads it), `mobile/` (member app, runtimes 1.6.1 and 1.7.0, and the member web app at m.esamithi.com)
**Builds on:** the loan engine in `server/lib/loanAccrual.js` (starting figures plus a date-ordered replay of payments and balance corrections), the repayment window (`RepayLoanDialog.tsx`), and the loan rules in `server/routes/loans.routes.js` (`validateLoanRules`).

---

## 0. Summary

Today, when a member who is still repaying a loan asks for more money, the office issues a **second, separate loan**. The member then has two loans:
- two balances;
- two monthly interest charges;
- two repayment histories;
- two statements.

The office has to choose the right loan for every bill.

This feature lets the office **top up the existing loan** instead. The new money is added to the loan the member already has, so the member keeps **one loan, one balance and one statement**.

On the top-up date:
1. Any interest and fine still owed on the loan is settled first, out of the top-up money. The member receives the rest in cash.
2. The top-up amount is added to the principal.
3. From the next charge day, interest is worked out on the new, larger principal.

The top-up is an event in the loan's history, exactly like a payment or a balance correction. It can be dated in the past for a paper record, it can be undone while nothing depends on it, and the loan page, the printed statement and the member app all show it.

When a member who already has an open loan is chosen in **Issue New Loan**, the system offers **Top up the existing loan** as the default.

An optional later phase (§8) **combines two loans that already exist**, for members who were given separate loans before this feature.

### 0.1 Decisions for the owner

**Answered on 13 December 2026: every recommended choice below was accepted (T1–T7).** The owner also decided:
- A member can borrow again up to the society's **full loan limit**, not only the amount already repaid.
- T5, the tool that combines two existing loans, comes **later**. It is not part of this release.
- T7 is sent as a **push message**. The app has no notice list for a single member, so the lasting record is the row in the loan's history.
- Each loan also gets a **ledger page** number (§7.8).
- Top-ups also work in **Migration Mode**, like new loans and repayments already do.

Each decision has a recommended default. The rest of this document is written as if the default is chosen. A different choice changes only the section named.

| # | Question | Recommended default | Other choices | Section |
|---|---|---|---|---|
| T1 | What happens to the interest and fine still owed on the top-up date? | **Settled from the top-up money.** The member receives the top-up minus what was owed, and the receipt shows both figures. | (b) They must be paid in cash first, and the top-up is refused until the loan owes no interest or fine. (c) They stay owed and the top-up is added on top. | §3.3 |
| T2 | When is interest first charged on the new money? | **On the loan's normal charge day, as a full month,** the same way the paper book counts interest by whole months. | (b) A part month: the first charge on the new money covers only the days since the top-up. (c) The charge day moves to the top-up date. | §3.4 |
| T3 | Guarantors | **The loan's two guarantors stay.** The officer confirms them in the top-up window and can replace either one. | (b) Two guarantors must be chosen again every time. | §3.5 |
| T4 | Can a member still get a separate second loan? | **No, by default.** A society setting, *Second loans*, is **Top up only**. An administrator can switch it to **Top up or separate loan**. | (b) Always allow both. (c) Top up only, with no setting. | §3.1, §7.3 |
| T5 | Members who already have two separate loans | **Phase 2:** an administrator tool that combines them into one loan (§8). | (b) Leave them as they are until one is paid off. | §8 |
| T6 | Member app | **Show the top-up in the loan's history, and add "Increase my loan" to the member's loan request.** | (b) Show it in the history only. | §7.5, §7.6 |
| T7 | Tell the member | **A push and an in-app notice** to the member: "Your loan was increased by Rs. X. New balance Rs. Y." | (b) Nothing; the member sees it in the app. | §7.5 |

### 0.2 Terms

| Term | Meaning |
|---|---|
| **Top-up** | Money added to an open loan. It raises the principal and is paid out of a wallet. |
| **Top-up amount** | What the society lends this time, for example Rs. 50,000. |
| **Arrears** | The interest and fine the loan owes on the top-up date, after that day's charge. |
| **Cash to member** | The top-up amount minus the arrears settled from it (decision T1). |
| **Total lent** | The first amount plus every top-up. Today's "Original Principal" becomes "Total lent" (§5.2). |

---

## 1. Goals and non-goals

**Goals**
1. One member, one open loan. A second request adds to the loan they have.
2. The figures stay exactly as reliable as today. A top-up entered late with its real date gives the same balances it would have given on the day, through the same replay engine.
3. Nothing is hidden. The loan page, the printed statement and the member app show each top-up with its date, amount, arrears settled and cash paid out.
4. Mistakes can be undone safely, with the same rules as undoing a payment.
5. Old member-app builds keep working and show sensible figures.

**Non-goals for this version**
- Different interest rates per loan. Rates stay society-wide settings.
- Changing the repayment period or instalments. eSamithi loans have no fixed schedule today; interest is charged monthly on what is owed.
- Reducing a loan, writing off principal, or moving money between members' loans.
- Topping up a loan that is **Paid** (issue a new loan instead) or **Defaulted**.
- Entering top-ups that happened before a paper loan's starting figures. Those figures already include them.

---

## 2. Who can do what

| Action | Administrator | Staff user | View-only |
|---|---|---|---|
| See top-ups on the loan page, statement and list | ✓ | ✓ | ✓ |
| Top up a loan | ✓ | ✓ | — |
| Undo a top-up | ✓ | ✓ | — |
| Change the *Second loans* setting (T4) | ✓ | — | — |
| Combine two loans (§8, phase 2) | ✓ | — | — |

Top-up and undo follow the same rule as issuing a loan and undoing a payment today: any non-view-only staff login. The server checks every action. The screens hide what a login can't do, but that is only for convenience.

---

## 3. How a top-up works

### 3.1 Which loans can be topped up
- Only a loan with status **Active** or **Overdue**, owned by the member. Migration Mode makes no difference.
- **One open loan per member** when *Second loans* is **Top up only** (T4). If a member already has two open loans from before (§8), the officer chooses which one to top up.
- The top-up date can't be in the future, can't be before the loan was issued, and can't be before the loan's starting figures. These are the same date rules as a payment (`checkPaymentDate`).

### 3.2 The amount and the limits
- The top-up amount must be more than zero.
- **Loan limit.** The member's open principal on the top-up date (all open loans, after that day's events) plus the top-up amount must not exceed **Maximum Loan Limit** when the limit is set (it is not 0). This is the same headroom rule as `validateLoanRules` and the member loan request, so the error text matches: "Outstanding principal is Rs. X; only Rs. Y is available."
- **Wallet.** The chosen wallet must be active and hold at least the **cash to member**.
- **Arrears cover (T1 default).** The top-up amount must be at least the arrears, otherwise there is no cash left to pay out. If it is less, the window says: "This loan owes Rs. 2,150.00 in interest and fines on this date. The top-up must be at least that much, or record a payment first."

### 3.3 Arrears on the top-up date (decision T1)
**Default: settled from the top-up money.**
1. Work out the balance on the top-up date, after that day's charge if the date is a charge day (see §4.2).
2. Arrears = interest owed + fine owed on that date.
3. The system records a **settlement payment** of exactly the arrears, dated the top-up date. It is a normal `loan_payments` row: the fine is paid first, then interest. Its payment method is *Deducted from top-up* and its bill number is the top-up's reference. Its interest and fine become income rows in the usual way.
4. The top-up adds the **full top-up amount** to the principal.
5. The wallet pays out only the **cash to member**: the top-up amount minus the arrears.

After the top-up the loan owes no interest and no fine, so an **Overdue** loan becomes **Active**.

*Choice (b), paid first:* the top-up is refused while arrears are above 0. The window links to **Record Repayment** with the arrears filled in.
*Choice (c), carried over:* no settlement payment. The arrears stay owed and keep being fined as unpaid interest, and the cash to member is the whole top-up amount.

### 3.4 Interest on the new money (decision T2)
**Default: the loan keeps its charge day, and the next charge is a full month on the whole principal.** This is how the engine and the paper book already work: on each charge day, interest is added on the principal owed that day.

Example: the charge day is the 10th and the top-up is on 15 Dec. On 10 Jan the loan is charged 2 % of the whole principal, including the new money, although it was out for only 26 days.

The window shows this before the officer confirms: "Next interest: 10 Jan 2027, Rs. 2,200.00 (2 % of Rs. 110,000.00)".

*Choice (b), part month:* the first charge after the top-up is 2 % of the old principal plus 2 % × (days since the top-up ÷ days in that month) of the top-up. This needs a new rule in the engine (§4.3).
*Choice (c), new charge day:* the loan's `accrual_day` becomes the top-up day. Interest on the old principal for the days since the last charge is added on the top-up date as a part month, and is then settled as arrears under T1.

### 3.5 Guarantors (decision T3)
- The window lists the loan's two guarantors, ticked. The officer confirms they agree to the larger loan, or replaces one or both with the usual picker. A replacement follows the existing rules: two different people, not the borrower, and the 10-borrower cap per guarantor.
- A guarantor change is saved **with the top-up**, in `loan_topups.guarantors_before` and `guarantors_after`, so the loan page shows who guaranteed what and from when. Undoing the top-up restores the earlier guarantors.
- The top-up uses no extra guarantor "slot": the cap counts distinct borrowers, and the borrower is the same.

### 3.6 Undo
- Undo removes the top-up, its settlement payment and those income rows, and gives the **cash to member** back to the wallet it came from. The loan is then worked out again.
- It is refused, with the reason, in the same cases as undoing a payment:
  - **OVERPAY_LATER:** a later payment would then be more than was owed. This is the usual case once the member has started repaying the larger loan.
  - **SPLIT_LATER:** a later payment that was split by hand would no longer fit its balance.
  - The loan is **Defaulted**.
- Deleting a whole loan (the existing loan delete) gives every top-up's cash back to its wallet as well as the first disbursement.

---

## 4. The loan engine

### 4.1 A new event: the top-up
`computeLoan` takes a third event list, `topups: [{ id, date, after, amount }]`. When a top-up is reached in date order, **principal += amount**. The settlement payment is an ordinary payment, so the engine needs nothing new for it.

`syncLoan`, `previewPayment` and `previewAdjustment` load top-ups next to payments and corrections, so every existing path (repayment, correction, undo, the list, the member app) sees them with no further work.

### 4.2 Order on the same date
- **Charge day:** a top-up on a charge day comes **after** that day's charge (`next <= date`, where payments and corrections use `next < date`). The new money is never charged interest on the day it is lent, and the arrears it settles include that day's charge.
- **Same date as payments or corrections:** like a balance correction, the top-up sits after the events entered before it (`after_payment_id`) and before those entered later. Its own settlement payment always comes directly before it.

### 4.3 Part-month interest (only if T2 = b)
The top-up event records `partial_from = date`. At the next charge, interest on that amount is multiplied by (days from the top-up to the charge ÷ days in the period) and rounded to the cent. Later charges are whole months again. Unit tests must cover a month-end charge day (the 31st) and February.

### 4.4 What must not change
- Loans with no top-up give exactly the same figures as before. Every existing `loanAccrual.test.js` and `loans.db.test.js` case still passes unchanged.
- Payments inside the starting figures (`in_opening = 1`) are never touched.
- Hand splits keep their "never moves" rule: a backdated top-up that would break a later hand split is refused with **SPLIT_LATER**.

---

## 5. Data model (migration 031, idempotent, appended to `server/migrations/index.js`)

### 5.1 New table `loan_topups`
| Column | Type | Notes |
|---|---|---|
| `id` | INT PK | |
| `loan_id` | INT NOT NULL | FK `loans.id`, ON DELETE CASCADE |
| `date` | DATE NOT NULL | the top-up's real date |
| `after_payment_id` | INT NULL | ordering on the same date (§4.2), as in `loan_adjustments` |
| `amount` | BIGINT NOT NULL | top-up amount in cents |
| `arrears_interest` | BIGINT NOT NULL DEFAULT 0 | settled from the top-up (T1) |
| `arrears_fines` | BIGINT NOT NULL DEFAULT 0 | settled from the top-up (T1) |
| `cash_paid` | BIGINT NOT NULL | `amount − arrears_interest − arrears_fines` |
| `wallet_id` | INT NOT NULL | the wallet the cash came from |
| `settlement_payment_id` | INT NULL | FK `loan_payments.id` of the arrears payment |
| `reference` | VARCHAR(50) NULL | voucher or bill number from the paper record |
| `notes` | VARCHAR(255) NULL | office only, never shown to members |
| `guarantors_before` | JSON NULL | member ids before a guarantor change (§3.5) |
| `guarantors_after` | JSON NULL | member ids after it |
| `kind` | ENUM('topup','merge') NOT NULL DEFAULT 'topup' | `merge` is only for §8 |
| `merged_loan_id` | INT NULL | §8 only |
| `created_by_name` | VARCHAR(255) NOT NULL | who entered it |
| `created_at` | DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP | |

Index `(loan_id, date, id)`.

### 5.2 `loans.principal_amount` becomes "total lent"
- On a top-up, `principal_amount += amount` in the same transaction; an undo takes it off again. The **first amount** is `principal_amount − SUM(loan_topups.amount)`.
- Why: every existing screen and older member-app build reads `principal_amount` as "how much was lent". The member app's progress bar is `(principal_amount − principal_owed) ÷ principal_amount`. Keeping `principal_amount` equal to everything lent keeps those figures right without an app update.
- The office card label changes from **Original Principal** to **Total lent**, with "first loan Rs. 100,000 + 1 top-up" under it. The member app label changes the same way in the update (§7.5).

### 5.3 `loan_payments.payment_method`
The column is a `VARCHAR(30)`, so no schema change is needed. Settlement payments use the new value **Deducted from top-up**. Receipts and lists show it as "Settled from top-up", and the repayment window never offers it as a choice.

### 5.4 Settings
`second_loan_mode`: `topup` (default) or `topup_or_separate` (T4).

---

## 6. Server API

| Method and path | Purpose |
|---|---|
| `GET /api/v1/loans/:id/topup-preview?date=&amount=&wallet_id=` | The balance on that date and the arrears. Also returns the cash to member, the new principal, the next charge date and its interest, the headroom, and any error (limit, wallet funds, arrears cover, later payments that would break). A GET, so a view-only login can see it; it writes nothing. |
| `POST /api/v1/loans/:id/topups` | Body: `{ date, amount, wallet_id, reference?, notes?, guarantor_ids?, client_ref }`. Runs the same checks inside a transaction, with the loan row locked. It writes the settlement payment, the top-up and any guarantor change, adjusts the wallet by `−cash_paid` (the settlement payment's money never leaves the wallet), syncs the loan, and returns the new figures. `client_ref` makes a retry safe: the same `client_ref` returns the first result. |
| `DELETE /api/v1/loans/:id/topups/:topupId` | Undo (§3.6). |
| `GET /api/v1/loans/:id` | Gains `topups: [...]` and `first_amount`. Payments gain `settles_topup_id` for settlement rows. |
| `GET /api/v1/loans` | Each loan gains `topup_count` and `last_topup_date`. |
| `GET /api/v1/me/loans/:id` and `GET /api/v1/me/statement` | Members see each top-up's date, amount, arrears settled and cash paid. They never see `notes`, `reference`, the wallet or who entered it. |
| `POST /api/v1/me/requests` | Type `loan` gains `mode: 'new' \| 'topup'` and `loan_id` (T6). The headroom rule is unchanged. |
| `POST /api/v1/loans` (issue) | When `second_loan_mode = topup` and the member has an open loan: **409 `HAS_OPEN_LOAN`**, with the open loan's id, so the window can offer the top-up. |

**Stable error codes:**
- `TOPUP_NOT_ALLOWED`: Paid or Defaulted
- `TOPUP_BELOW_ARREARS`
- `LOAN_LIMIT`
- `INSUFFICIENT_FUNDS`
- `BEFORE_OPENING`, `FUTURE_DATE`, `BEFORE_ISSUE`: the existing date codes
- `SPLIT_LATER`, `OVERPAY_LATER`: undo and backdating
- `HAS_OPEN_LOAN`

---

## 7. Screens

### 7.1 Loan page (office web): the **Top up loan** button
- Placement: next to **Record Repayment**, for any non-view-only login, on Active and Overdue loans.
- **The window shows:**
  - The member, and the balance on the chosen date: fine, interest, principal and total.
  - The fields: **Top-up amount**, **Date** (today by default), **Pay out from wallet**, **Reference**, **Notes**.
  - A summary that updates as the officer types (from `topup-preview`):
    - Arrears settled from the top-up: Rs. 2,150.00 (fine Rs. 150.00, interest Rs. 2,000.00)
    - **Cash to give the member: Rs. 47,850.00**
    - New principal: Rs. 110,000.00
    - Next interest: 10 Jan 2027, Rs. 2,200.00
  - **Guarantors:** the two names, each with *Change*.
  - The loan-limit headroom, and any error, in plain words.
  - A warning if later payments will be worked out again, as in the repayment window.
- **Confirm button:** "Top up and pay out Rs. 47,850.00". After saving, the officer can print a **top-up voucher**: member, date, amount, arrears settled, cash paid, new balance, guarantors, and signature lines for the member and two officers.

### 7.2 Loan page: the history
- The **Repayment History** card becomes **Loan history**. Payments, balance corrections and top-ups are listed together in date order.
- A top-up row shows a **Top-up** badge, the amount, the arrears settled, the cash paid and the reference. It has an undo button that follows §3.6, with the reason shown when undo is refused.
- The settlement payment shows directly above its top-up, marked *Settled from top-up*, with no undo button of its own; it is undone only together with its top-up.
- The cards read **Total lent**, Remaining Principal, Outstanding Interest and Outstanding Fine.
- **Print Statement** lists the top-ups in date order with the payments.

### 7.3 Issue New Loan when the member has an open loan
- After the member is chosen, the existing **Existing active loans** panel adds: "Sunil already has loan #24 (Rs. 60,000.00 left). **Top up that loan instead**". The button opens §7.1 with the amount carried over.
- With *Second loans* = **Top up only**, the rest of the form is disabled for this member and the panel says why. An administrator sees "Change this in Settings".
- With **Top up or separate loan**, both are possible, and top-up is the highlighted choice.

### 7.4 Loan Portfolio list and the treasurer's check list
- **Loan Portfolio:** a small **Topped up** badge on loans with a top-up, and **Total lent** in place of the original amount.
- **Export CSV:** new columns **Top-ups since start** (count and total) and **Cash paid out on top-ups**.

### 7.5 Member app (OTA on both runtimes, and the member web app)
- **Loan details:**
  - The header shows *Total lent Rs. 150,000.00 (first Rs. 100,000.00 + top-up Rs. 50,000.00 on 15 Dec 2026)*.
  - The history shows a **Loan increased** row: "Rs. 50,000.00 · Rs. 2,150.00 interest and fines settled from it · Rs. 47,850.00 paid to you".
- **Home loan card:** still one loan, with the new balance. Nothing to change there.
- **Push (T7):** the server sends it to the member when the top-up is saved: "Your loan was increased by Rs. 50,000.00 on 15 Dec 2026. New balance Rs. 110,000.00." Tapping opens the loan.
- **Older app builds:** they read the top-up as part of the loan's figures, because `principal_amount` is total lent (§5.2). They don't show a top-up row; that is acceptable.

### 7.6 Member loan request (T6)
- A member with an open loan sees **Increase my loan** in place of **Request a loan**. The form shows the current balance, how much more they can ask for, and the arrears that would be settled from it.
- The officer opens the request from the requests queue and lands on §7.1 with the amount filled in.

### 7.7 Language
Every new label, message and receipt line is in English and Sinhala.

Proposed Sinhala terms, which need a native check before release:

| English | Sinhala |
|---|---|
| Top up loan | ණය වැඩි කරන්න |
| Top-up | ණය වැඩි කිරීම |
| Total lent | මුළු ණය මුදල |
| Settled from top-up | වැඩි කළ මුදලින් පියවූ |
| Cash to give the member | සාමාජිකයාට දෙන මුදල |
| Loan increased | ණය වැඩි කළා |

---

### 7.8 Ledger page (office only)
The paper ledger gives each loan its own page. When the page is full, the loan moves to a new page.
- Each loan has a **Ledger page** (text, up to 50 characters). It is shown on the loan page, in the repayment window and in the loan list, where it can also be searched. It is the last column of the list's CSV export.
- Selecting it opens **Change ledger page**: type the new number and save. No figure on the loan changes.
- The old numbers are kept with the date and who changed them ("12 → 45").
- It can be entered when a new loan is issued and when a paper loan is added.
- **Members never see it.**
- Data (migration 032): `loans.ledger_page` and the table `loan_ledger_pages`. API: `PUT /api/v1/loans/:id/ledger-page`.

## 8. Phase 2: combine two existing loans (T5)

This is for members who already have two separate open loans. An administrator opens the **newer** loan (B) and chooses **Combine into loan #A**.

On the chosen date:
1. B's remaining principal is added to A as a top-up of kind **merge**. No cash moves, because the money was already paid out when B was issued.
2. B's interest and fine owed on that date are added to A's through a balance correction on A. The reason is filled in automatically: "Combined from loan #B".
3. B closes with a new status, **Merged**. Its history stays readable and links to A, and B's payments are never re-split again.
4. A's guarantors stay, and B's guarantors are released from B. The window lists both pairs so the officer can choose A's guarantors (§3.5).

Undo works only while A has no later events. It reopens B and removes the merge top-up and the correction.

Both the member app and the office show "Loan #B was combined into this loan on (date)".

---

## 9. Money, reports and accounts

**The wallet**
- A top-up moves only the **cash to member** out of the wallet.
- The settlement payment's interest and fine are **income** on the top-up date, exactly like a repayment, so the cash book still balances: the wallet goes down by the top-up amount and comes back up by the arrears.

**Reports**
- Any report or total of *money lent in a period* must count top-ups on their own dates. That includes the Financial Hub, the annual accounts and any "loans issued" figure.
- A code search on 10 Dec 2026 found no such report besides the loan list. The developer must confirm that when building.

**Arrears and loan-aging reports** keep working from the loan's figures, which the engine already produces.

---

## 10. Edge cases and failures

| Case | What happens |
|---|---|
| A top-up dated in the past, with later payments already entered | The loan is worked out again. Later automatic splits move (more interest from the larger principal), and the window warns first. A later hand split that no longer fits refuses the top-up with **SPLIT_LATER**. |
| The top-up is less than the arrears (T1 default) | Refused with **TOPUP_BELOW_ARREARS** and the arrears figure. |
| The top-up date is a charge day | The day's charge comes first, so the arrears include it, and the new money is charged from the next charge day. |
| The wallet doesn't hold enough cash | Refused with **INSUFFICIENT_FUNDS** and the wallet's balance. |
| The same top-up is sent twice (double click, network retry) | `client_ref` returns the first result, and nothing is written twice. |
| Two officers top up the same loan at the same moment | The loan row is locked in the transaction. The second one sees the new balance and is checked again. |
| Undo after the member has repaid part of the larger loan | Refused with **OVERPAY_LATER**. The officer undoes the later payments first, or uses a balance correction. |
| A balance correction dated before a top-up | Allowed. It changes the arrears the top-up settled: the settlement payment's split moves, as later payments do today. A correction that leaves the settlement payment more than owed is refused (**CORRECTION_OVERPAY**). |
| The loan is deleted | Every top-up's cash goes back to its wallet, along with the first disbursement. The settlement payments go the same way as other payments. |
| An old member-app build | Shows the right balance and "total lent", but no top-up row. |
| Migration Mode | Top-ups work as usual. A date before the loan's starting figures is refused. |

---

## 11. Testing and acceptance

### 11.1 Engine (`loanAccrual.test.js`)
1. A top-up adds to the principal on its date, and the next charge is on the larger principal (T2 default).
2. A top-up on a charge day comes after that day's charge.
3. The settlement payment clears exactly the interest and fine owed, and the loan becomes Active.
4. A backdated top-up re-splits later automatic payments, and makes a later hand split a misfit.
5. Loans with no top-ups give exactly the figures they gave before. All existing tests pass unchanged.
6. (If T2 = b) part-month interest, including the 31st and February.

### 11.2 Database and API (`loans.db.test.js`)
1. A top-up writes the settlement payment, its income rows, the wallet change (`−cash_paid`), `principal_amount += amount` and the top-up row, all in one transaction.
2. Each refusal has its own code: limit, wallet funds, below arrears, Paid, Defaulted, future date, before the opening figures.
3. Undo gives back the cash, removes the settlement and its income, and restores the guarantors. It is refused with **OVERPAY_LATER** and **SPLIT_LATER**.
4. `client_ref` makes a retry return the first result.
5. Issuing a loan to a member with an open loan returns **HAS_OPEN_LOAN** under *Top up only*, and is allowed under *Top up or separate loan*.
6. The member API shows the top-up, never the notes or the reference, and is isolated between members and between societies.

### 11.3 Office web (vitest and a check in a real browser)
1. The top-up window shows the arrears, the cash to member, the new principal and the next interest from the preview, and confirms with the cash figure in the button.
2. The history lists the top-up with its settlement payment, and undo explains a refusal.
3. Issue New Loan offers the top-up for a member with an open loan.
4. English and Sinhala texts are complete, and no text overflows at 1280 px or in the desktop shell.

### 11.4 Member app
- Loan details show the top-up row and *Total lent*. The push opens the loan.
- The **Increase my loan** request works.
- Old builds show correct balances.
- Device check by the owner on the test society **PRO-2547**, never on a live society.

### 11.5 Acceptance (owner)
- **A1.** Top up a loan with arrears: the member receives the right cash, the arrears are income on that date, and the loan has one balance.
- **A2.** The printed statement and the member app show the top-up the same way.
- **A3.** A top-up entered late with its real date gives the figures it would have given on the day.
- **A4.** Undo returns everything as it was, and refuses when a later payment depends on it.
- **A5.** A second request for a member with a loan leads to a top-up, not a second loan.

---

## 12. Release plan

Each phase can ship on its own. Only the server phase changes the database.

| Phase | Scope | Ships by |
|---|---|---|
| **L0** | This document, with decisions T1–T7 answered (done 13 Dec 2026) | — |
| **L1** | Server: migration 031, engine event, preview, top-up, undo, `HAS_OPEN_LOAN`, member API fields, tests | `deploy-api.sh` (with a backup) |
| **L2** | Office web: Top up window, voucher, loan history, Issue New Loan redirect, list badge, CSV, setting | `deploy-web.sh` |
| **L3** | Member app: history row, Total lent, push and notice, Increase my loan | OTA from `main` (1.7.0) and from the `ota-1.6.1` worktree (run the fingerprint check first), plus the member web app |
| **L4** | Combine two loans (§8), if T5 is accepted | API and web |

The first top-up on a live society should be entered by the office while the owner watches, then checked against the paper book.

---

## 13. Risks

| Risk | Mitigation |
|---|---|
| The office tops up the wrong loan or the wrong amount | The preview shows every figure before saving, and undo works until a later payment depends on it. |
| The member expected the full top-up in cash (T1) | The window, the voucher and the member app all show the arrears settled and the cash paid, side by side. |
| Full-month interest on new money feels unfair (T2) | It is stated before confirming, and T2 (b) or (c) can be chosen instead. |
| Old app builds | `principal_amount` keeps meaning "lent", so balances and progress stay right. |
| Backdated top-ups move later figures | The same date-ordered replay and refusals as for payments and corrections, which are already tested in production. |

---

## Appendix A: worked example (T1 and T2 defaults)

The rates are 2 % interest a month, and a 5 % fine a month on interest that was not paid.

1. **10 Jun 2026:** Sunil borrows Rs. 100,000.00. His charge day is the 10th.
2. **By 10 Dec 2026:** he has repaid the principal to Rs. 60,000.00. The 10 Dec charge adds 2 % of 60,000.00, which is **Rs. 1,200.00** of interest. He has not paid it.
3. **15 Dec 2026:** he asks for Rs. 50,000.00 more, and the office tops up loan #24:
   - Arrears on 15 Dec: interest Rs. 1,200.00, fine Rs. 0.00.
   - A settlement payment of Rs. 1,200.00 is recorded as **interest income on 15 Dec**.
   - **Cash to Sunil: Rs. 48,800.00.** The wallet goes down by Rs. 48,800.00.
   - Principal: Rs. 60,000.00 + Rs. 50,000.00 = **Rs. 110,000.00**. Interest owed: Rs. 0.00. Status: Active.
4. **10 Jan 2027:** interest is 2 % of Rs. 110,000.00 = **Rs. 2,200.00**.
5. If Sunil does not pay it, the **10 Feb 2027** charge first fines the unpaid Rs. 2,200.00 at 5 % (**Rs. 110.00**). It then adds that month's interest of Rs. 2,200.00.

With the T1 choice (c), Sunil would receive Rs. 50,000.00, and the Rs. 1,200.00 would stay owed. It would be fined Rs. 60.00 on 10 Jan if still unpaid then.

## Appendix B: what is reused

| Need | Already in the code |
|---|---|
| Balances on any date, in date order | `computeLoan` / `syncLoan` (starting figures plus a replay) |
| Ordering on the same date | `after_payment_id`, as for balance corrections (`loan_adjustments`) |
| Settling interest and fine as income | the normal repayment path (`syncLedgerRow`) |
| Refusing changes that break later payments | `overpaid` / `misfits` → `OVERPAY_LATER` / `SPLIT_LATER` |
| The loan-limit headroom | `validateLoanRules` and the member loan request |
| Guarantor rules and the 10-borrower cap | `validateLoanRules` |
| Undo with the money given back | payment undo and loan delete |
