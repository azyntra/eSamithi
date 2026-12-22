# eSamithi — Officer Roles on the Phone (නිලධාරී භූමිකා) Requirements

**Status:** Decisions R1–R12 accepted as recommended (★) on 20 December 2026 · O1 and O1b live on the production API (§13.1, §13.2) · O2 built and on the testbed, not yet in production (§13.3) · **Date:** 20 December 2026
**Owner:** Sachira · **Applies to:** `server/` (API, permission engine, shared money rules), `web/` (office web app and the desktop shell that loads it), `mobile/` (member app on runtimes 1.6.1 and 1.7.0, and the member web app at m.esamithi.com)
**Builds on:**
- **Officer positions:** `server/lib/officers.js`, which already gives an office system user a Secretary, President or Treasurer position linked to a member.
- **Attendance staff:** the permission in `server/middleware/attendanceStaff.js`. See `docs/MOBILE-STAFF-ATTENDANCE-REQUIREMENTS.md`.
- **The Secretary's tools:** meeting minutes and agendas. See `docs/MEETING-MINUTES-REQUIREMENTS.md` and `docs/MEETING-AGENDAS-REQUIREMENTS.md`.
- **The money engine:** the loan replay engine in `server/lib/loanAccrual.js`, and the income, expense and wallet routes.

---

## 0. Summary

Today, a samithi's officers do almost all of their work at the office computer. The President, Treasurer and Secretary are elected members who live in the village, and most of their real work happens away from the office:
- at the monthly meeting;
- at a funeral house;
- at a member's door when a fee or loan instalment is paid.

The phone app gives them only two officer tools:
- marking attendance;
- the Secretary's meeting minutes and agendas.

This feature makes the member app **role-aware**:

1. **In the office web app**, an administrator gives a member a **role**: President, Treasurer, Secretary, Collector, and so on. Each role carries a set of **permissions**. Every role, and every change to it, has a start date, an end date and a full history.
2. **In the member app**, that member sees an **Officer** area with **only the tools their role allows**. Examples:
   - collect a membership fee and send an e-receipt;
   - record a loan repayment;
   - review and approve a loan request;
   - see the society's cash and bank balances and the arrears list;
   - start a death case and its notice;
   - record an expense with a photo of the bill;
   - mark attendance (existing);
   - prepare meeting minutes and agendas (existing).
3. **Members without a role see no change at all.** The member app stays exactly as simple as it is today.

**What makes this safe:**
- **Checked on every request.** The server checks the role on every request, never trusting the phone. Ending a role in the office takes effect on the officer's very next tap.
- **Confirmation for money.** Every money action and approval needs a PIN or fingerprint.
- **Cash custody.** Cash collected on a phone sits in a **"cash with &lt;officer&gt;" custody wallet** until the Treasurer confirms the handover.
- **Two people for big decisions.** Loan approvals, large expenses and death payouts follow a two-person **approval rule**.
- **Receipts and an audit trail.** The member gets a receipt push for every payment, and every action is recorded in an **officer activity log** the office can read.

**One rule book.** The phone and the office run the **same money rules**. The loan repayment split, fines, fee months and wallet balances are moved out of the office routes into shared libraries, as was already done for attendance (`server/lib/attendance.js`).

**Releases.** Everything ships **over the air** to both Android runtimes (1.7.0 and 1.6.1), because the camera, image picker, fingerprint, secure storage, print and share modules are all already in the app. It also ships to m.esamithi.com for iPhone. The work is split into six releases (§13). Each release can be used on its own; the first gives read-only views and the existing tools under one Officer area.

### 0.1 Decisions for the owner

Each decision has a recommended choice, marked ★. If you agree with all of them, reply "all recommended".

| # | Decision | Options |
|---|---|---|
| R1 | **Where roles live** | ★ **A.** On the **member**. A new roles list in the office; no office login is needed to be an officer. The existing Secretary/President/Treasurer positions and the attendance-staff tick move into it automatically. · **B.** Keep roles on office system users, as the Secretary is today. Every officer then needs an office login too. |
| R2 | **How officers reach their tools** | ★ **A.** An **Officer card at the top of Home** and an **Officer tools** row in Me, both opening one **Officer hub**. The five tabs stay the same for everyone. · **B.** A sixth **Officer** tab, shown only to officers. |
| R3 | **Money on the phone** | ★ **A.** Yes, from release O4: membership fees, other member income and loan repayments, with e-receipts, cash custody and handover. · **B.** Read-only money views only; all payments are still entered in the office. |
| R4 | **Issuing a loan (paying out money)** | ★ **A.** Phone **approves** the request. The office **issues** the loan, as today. · **B.** The Treasurer can also issue the loan from the phone after it is approved. |
| R5 | **Approval rules** (editable later in the office) | ★ Loan request: **2 approvals** from President, Treasurer and Secretary. Expense over **Rs. 5,000**: **1 approval** from another officer. Death benefit payout: **1 approval** from the President or Treasurer. Nobody approves their own record, their own loan or a loan they guarantee. |
| R6 | **Extra check for money and approvals** | ★ **PIN or fingerprint** before every money action and approval. The Officer hub locks after **10 minutes** without use. · Alternative: once per app opening. |
| R7 | **Receipt numbers for phone payments** | ★ An automatic e-receipt number per society (for example **ER-2026-000145**). The paper bill number can also be typed if the officer writes a paper receipt too. |
| R8 | **Phone numbers of members** | ★ Shown to roles with the **Member contacts** permission (by default President, Secretary, Treasurer, Collector). Never NIC numbers. |
| R9 | **Office administrators and approvals** | ★ An office administrator may also approve or reject in the office web app. This is marked as "approved in the office by &lt;name&gt;" in the log. |
| R10 | **Offline** | ★ v1 money actions need the internet; the phone says so clearly. A safe offline queue for collections comes in O6. |
| R11 | **Custom roles** | ★ v1 has nine ready-made roles, and the office can change each role's permissions. Creating brand-new roles comes in O6. |
| R12 | **Sinhala names of the roles** | ★ The names in Appendix C, to be checked by a native speaker. |

---

## 1. Goals, users and design rules

### 1.1 Goals

- **G1:** An office administrator can make any member an officer, and later end that, in under a minute. Every change is recorded.
- **G2:** An officer sees their tools on their own phone within one refresh, and loses them on the very next request after the role ends.
- **G3:** The Treasurer or a Collector can take a payment at a member's house, and the member gets a receipt on their phone, in **under 60 seconds and 6 taps**.
- **G4:** Loan requests, large expenses and death payouts are decided by the right officers from their phones, with the two-person rule enforced by the server.
- **G5:** Every officer action is traceable: who, in which role, when, from which device, what changed.
- **G6:** Members with no role notice nothing. There are no new tabs, settings or words for them.

### 1.2 People

| Person | Typical situation | What they need |
|---|---|---|
| **President (සභාපති)** | Retired teacher or farmer, 55–75, Sinhala-first, mid-range Android | See the society's money and arrears before a meeting; approve loans; start a death case at night. |
| **Treasurer (භාණ්ඩාගාරික)** | Handles cash daily, often the busiest officer | Take payments anywhere, send receipts, record expenses, see cash and bank, confirm cash handed over by collectors. |
| **Secretary (ලේකම්)** | Keeps records and writes notices | Existing minutes, agendas and attendance, plus notices, member requests and death notices. |
| **Collector (මුදල් එකතු කරන්නා)** | A trusted member who collects in one village area | Find a member, see what is due, take the payment, hand over the cash. Nothing else. |
| **Office administrator** | Runs the office web app | Assign and end roles, set what each role may do, follow the activity log, fix mistakes. |
| **Member** | Everyone | A receipt push when they pay an officer; a clear answer to their loan request. |

### 1.3 Non-goals for this release

- **Issuing loans or paying out cash from the phone** (R4-A). Approval happens on the phone; the payout stays in the office.
- **Office set-up on the phone.** Income and expense types, wallets, settings, system users, fixed deposits and assets stay in the office web app.
- **Deleting anything on the phone.** Corrections are voids with a reason, or undo within a short window.
- **Bluetooth receipt printers.** The receipt is shared as an image or PDF (WhatsApp, SMS, print through the phone).
- **Roles across societies.** A role belongs to one society. An officer in two societies switches society as today.

### 1.4 Design rules (so the app does not get complicated)

These rules are part of the requirements. Every screen in §6 is checked against them.

1. **No change for members.** Without a role: the same tabs, the same Home and the same Me as today.
2. **One door.** All officer tools are behind **one Officer hub**. The Officer card on Home and the Officer row in Me both open it, and so does every officer push.
3. **Only what you may do.** The hub shows a tool only if the role allows it. There are no disabled tiles and no "ask your admin" dead ends.
4. **Jobs, not menus.** The hub leads with **"Needs you"**: what is waiting for this officer (approvals, cash to confirm, requests), each one tap away.
5. **Three steps or fewer** for any job: find → check → confirm. The confirm screen says in one plain sentence what will happen.
6. **Always clear whose data it is.** Officer screens carry a slim **"Acting as Treasurer"** band in the officer accent colour, so a member never confuses another person's balance with their own.
7. **Big, worded, forgiving.** Tiles at least 64 dp tall with words, not just icons. Amounts in large figures. Undo where it is safe, and plain explanations where it is not.
8. **Everything the office can see.** Each phone action appears in the office with "Recorded on phone by &lt;name&gt; (Treasurer)".

---

## 2. What exists today (and what changes)

| Today | Where | What happens to it |
|---|---|---|
| Office system users have an **access role**: administrator, staff or view-only. | `users.role`, `server/middleware/auth.js` | **Unchanged.** This is office login access, a different thing from officer roles. |
| A system user may hold a **Society Position** (Secretary, President, Treasurer) and be linked to a member. Only one Secretary is allowed (`secretary_slot`). | `server/lib/officers.js`, Settings → Users dialog | **Moved** into officer roles (R1-A). Migration 033 creates a matching role for every linked position. **As built:** the Users dialog still edits the position, and both places stay in step: a position set there gives or ends the role, and a Secretary, President or Treasurer role given under Officers sets the linked user's position. |
| A member can be ticked as **attendance staff** (`members.app_staff_attendance`). | `server/middleware/attendanceStaff.js`, member page card | **Moved** into the **Attendance helper** role. The tick becomes that role, and the old column is kept and updated in step for older code (§8.6). |
| `/me/profile` returns `permissions: ['attendance', 'minutes']` and `officer_position`. | `server/routes/me.routes.js` | **Extended.** It adds `roles` and the full permission list, and still returns `'attendance'` and `'minutes'` so older app builds keep working. |
| The Me tab shows a **Society officer** group (Secretary) and **Attendance**. Home shows an attendance quick action. | `mobile/src/app/(tabs)/me.tsx`, `(tabs)/index.tsx` | **Replaced** by the Officer card and the Officer hub. The existing screens are reused inside the hub, not rebuilt. |
| All money rules live inside office route files. | `server/routes/loans.routes.js` (1,022 lines), `income.routes.js`, `expenses.routes.js` | **Moved** into shared libraries (§8.4) before any money tool reaches the phone. |

---

## 3. Terms

| Term | Meaning |
|---|---|
| **Role** | A named job in the society, for example Treasurer. It has a set of permissions. Nine come built in (§4.2). |
| **Permission** | One thing a role may do, for example "Collect payments" (`money.collect`). The list is fixed in code (§4.1); the office chooses which ones each role has. |
| **Officer** | A member who holds at least one active role. |
| **Term** | One period of a member holding a role, with a start date, an optional end date and who assigned it. Terms are never deleted. Ending one keeps it in history. |
| **Step-up** | Confirming with PIN or fingerprint just before a sensitive action. It lasts 5 minutes for the next actions (§9.2). |
| **Approval rule** | How many officers, and from which roles, must approve a kind of decision (§7). |
| **Custody wallet** | A wallet that holds cash collected by one officer until it is handed over (§5.6). |
| **Handover** | Moving cash from a custody wallet to the society's cash box or bank, confirmed by the receiver. |
| **Officer activity log** | The permanent list of everything done with officer permissions, on the phone or as an office override. |

---

## 4. Roles and permissions

### 4.1 Permission catalogue

The list is fixed in code (`server/lib/permissions.js`). A role can only use keys from this list; an unknown key in the database is ignored.

Risk levels:
- **Low:** reading the society's general information.
- **Medium:** reading private data about other members, or publishing to everyone.
- **High:** changing money or deciding for the society. These always need a step-up.

| Key | Name in the app | What it allows | Risk |
|---|---|---|---|
| **Members** | | | |
| `members.view` | See members | Directory with name, society ID, area, status and membership card. No NIC, no address detail, no phone. | Low |
| `members.contact` | Member contacts | Phone numbers, with a Call or WhatsApp button. The address line. | Medium |
| `members.money` | Members' money | A member's dues, fee months owed, loan balance, arrears and last payments. | Medium |
| `members.propose` | Propose member changes | Propose a new member, or a change to contact details or dependents. Goes to the office to apply. | Medium |
| **Money in** | | | |
| `money.collect` | Collect payments | Record membership fees, entrance fees, fines and other member income, and send the e-receipt. | High |
| `loans.repay` | Record loan repayments | Record a repayment. It is split into fine, interest and capital by the same rules as the office. | High |
| **Money out** | | | |
| `expenses.record` | Record expenses | Record an expense with a photo of the bill. It is held as **pending** until approved where a rule applies. | High |
| `expenses.approve` | Approve expenses | Approve or reject pending expenses. | High |
| **Society money** | | | |
| `money.view` | Society money | Cash and bank balances, this month's income and expenses, fixed deposits (total only), custody wallets. | Medium |
| `cash.receive` | Receive cash handovers | Confirm cash handed over by collectors, and record a bank deposit with the slip photo. | High |
| **Loans** | | | |
| `loans.view` | See loans | All loans, arrears list, guarantors. | Medium |
| `loans.decide` | Decide loan requests | Approve or reject members' loan and top-up requests under the approval rule. | High |
| **Requests and notices** | | | |
| `requests.handle` | Member requests | See and answer correction requests. Concerns stay office-only (§9.4). | Medium |
| `notices.publish` | Publish notices | Write and publish general and meeting notices, which sends a push. | Medium |
| **Deaths and benefits** | | | |
| `deaths.report` | Report a death | Start a death case for a member or dependent. Prepares the death notice and the benefit case. | Medium |
| `deaths.approve` | Approve benefit payouts | Approve the death benefit payout under the approval rule. | High |
| **Meetings** | | | |
| `attendance.mark` | Mark attendance | The existing scanner (`docs/MOBILE-STAFF-ATTENDANCE-REQUIREMENTS.md`). | Low |
| `attendance.view` | Attendance registers | See past registers and each member's attendance. | Low |
| `minutes.manage` | Meeting records | The existing Secretary tools for minutes and agendas. | Medium |
| **Reports and community** | | | |
| `reports.view` | Reports | Monthly, annual and arrears reports, shared as a PDF. | Medium |
| `puruka.moderate` | Puruka moderation | Hide reported Puruka posts. | Low |

### 4.2 Built-in roles and their default permissions

The office can change the permissions of any role (§5.3). "Max" is the most people who may hold the role at once. A blank means no limit.

| Permission | President | Vice President | Secretary | Asst. Secretary | Treasurer | Asst. Treasurer | Committee | Collector | Attendance helper |
|---|---|---|---|---|---|---|---|---|---|
| **Max holders** | 1 | 2 | 1 | 2 | 1 | 2 | — | — | — |
| `members.view` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | |
| `members.contact` | ✓ | | ✓ | | ✓ | | | ✓ | |
| `members.money` | ✓ | ✓ | | | ✓ | ✓ | | ✓ | |
| `members.propose` | | | ✓ | ✓ | | | | | |
| `money.collect` | | | | | ✓ | ✓ | | ✓ | |
| `loans.repay` | | | | | ✓ | ✓ | | ✓ | |
| `expenses.record` | | | | | ✓ | ✓ | | | |
| `expenses.approve` | ✓ | | | | ✓ | | | | |
| `money.view` | ✓ | ✓ | | | ✓ | ✓ | ✓ | | |
| `cash.receive` | | | | | ✓ | | | | |
| `loans.view` | ✓ | ✓ | | | ✓ | ✓ | | | |
| `loans.decide` | ✓ | | ✓ | | ✓ | | | | |
| `requests.handle` | | | ✓ | ✓ | | | | | |
| `notices.publish` | ✓ | | ✓ | | | | | | |
| `deaths.report` | ✓ | ✓ | ✓ | ✓ | | | | | |
| `deaths.approve` | ✓ | | | | ✓ | | | | |
| `attendance.mark` | | | ✓ | ✓ | | | | | ✓ |
| `attendance.view` | ✓ | ✓ | ✓ | ✓ | | | ✓ | | |
| `minutes.manage` | | | ✓ | | | | | | |
| `reports.view` | ✓ | ✓ | ✓ | | ✓ | | ✓ | | |
| `puruka.moderate` | | | ✓ | | | | | | |

**How the rules combine**
- **Several roles.** A member may hold several roles. Their permissions are the **union** of all their active roles.
- **Secretary.** There is still exactly one Secretary, the one who owns the minutes and agendas (`minutes.manage`). The meeting-records rules in the Minutes document stay as they are, with "the Secretary" now read from the roles list.
- **Assistant Secretary.** Can draft minutes but not publish them. This needs a small change in `server/lib/minutes.js`. Until then the Assistant Secretary has no `minutes.manage`.

### 4.3 Rules that permissions can never override

These are checked in the server for every role, including office overrides:

1. **Not for yourself.** No officer can record a payment, expense, approval or decision **for themselves or a dependent of theirs**. Example: the Treasurer's own fee is taken by another officer or the office.
2. **No conflict.** Nobody approves a loan request where they are the borrower or a guarantor.
3. **Two different people.** The person who records an expense cannot be its approver. The two approvals of a loan request must come from two different people.
4. **Officer must be active.** The member must be active, have app access, and the role must be active **today** (start ≤ today ≤ end, Sri Lanka time). The society's **Officer tools** switch (§5.4) must be on.
5. **Office has the final say.** An office administrator can void a phone record, end a role, or close a pending approval at any time, with a reason.

---

## 5. Office web app — managing officers

### 5.1 Settings → Officers (new tab)

```
Settings  ·  General  Users  Security  [Officers]  Types
┌──────────────────────────────────────────────────────────────────────┐
│ Officers                                    [ + Assign a role ]      │
│ Officer tools in the app:  ● On                 [ New committee… ]   │
├──────────────────────────────────────────────────────────────────────┤
│ Member              Role             Since        Until    App       │
│ K. Perera (TES-12)  President        1 Jan 2026   —        Today ✓   │
│ S. Silva  (TES-40)  Treasurer        1 Jan 2026   —        2 days    │
│ N. Fernando (TES-7) Secretary        1 Jan 2026   —        Today ✓   │
│ R. Kumara (TES-88)  Collector · Area: Pahala  3 Mar 2026 — Never ⚠   │
│ …                                                                    │
│  [Show ended terms]                                                  │
├──────────────────────────────────────────────────────────────────────┤
│ Roles and permissions  ›     Approval rules  ›     Activity log  ›   │
└──────────────────────────────────────────────────────────────────────┘
```

- **Assign a role:** pick a member (search by name or ID), a role, a start date (default today), an optional end date and a note. Checks:
  - the member is active with app access;
  - the role's max holders. If the role is full, the dialog offers to **end the current holder's term** on the same date, like today's Secretary reassignment;
  - a warning if the member has never signed in to the app ("They will see the tools after they sign in").
- **End a role:** set the end date (default today), with an optional reason. This takes effect on the officer's next request. **Before ending a Treasurer or Collector term**, the dialog shows the cash still in their custody wallet and pending approvals. The office can end the role anyway, and the custody balance stays visible as "Held by former officer" until handed over.
- **App column:** when the officer last opened the app, from `member_app_activity`, so the office can see who actually uses it.
- The **ended terms** list keeps the full history, for elections and audits.

### 5.2 Member page — Roles card

This replaces the existing **Attendance staff** card on the member page:
- It shows the member's active roles with their start dates, and an **Assign a role** button.
- Ended terms are shown under a collapsed "History" heading.

### 5.3 Roles and permissions editor

- A grid with roles as columns and permissions as rows, grouped as in §4.1, with a short explanation under each permission.
- High-risk permissions carry a shield mark.
- **Reset to default** for each role. Every change is logged, with who changed it and when.
- A change takes effect on each officer's next request.
- **Administrators only.** Staff and view-only office users see the grid read-only.

### 5.4 Society settings

| Setting | Default | Meaning |
|---|---|---|
| `officer_app_enabled` | Off until the office turns it on | The master switch. When it is off, no officer tools show, except the two that existed before this feature (attendance and minutes). Those keep their own existing switches. |
| `officer_idle_lock_minutes` | 10 | How long the hub stays unlocked without use (R6). |
| `officer_undo_minutes` | 15 | How long an officer can undo their own payment record. |
| `officer_cash_alert_days` | 3 | Cash held in custody longer than this shows a warning to the Treasurer and the office. |
| `officer_cash_limit` | Rs. 50,000 | No more cash collections once a custody wallet holds this much, until a handover. |
| `ereceipt_prefix` | `ER` | The prefix of e-receipt numbers (R7). |

### 5.5 Approval rules page

One row per kind of decision. The office sets:
- which roles may approve;
- how many approvals are needed (1–3);
- an amount above which the rule applies (expenses only);
- how long a decision may stay open before the office is reminded (default 3 days).

The defaults are those of R5. **A rejection by any approver ends the request.** A rejection needs a reason, which the member sees.

### 5.6 Cash custody and handover (office view)

- **Wallets page.** Custody wallets appear in their own group, "Cash with officers", showing each balance and its age. They are created automatically the first time an officer with `money.collect` or `loans.repay` takes cash. They cannot be edited or deleted by hand.
- **Dashboard.** A new tile: "Cash with officers: Rs. 37,500 · 1 older than 3 days".
- **Handover.** The office can also confirm a handover (the collector brings the cash to the office). This is logged as an office action.

### 5.7 Everywhere else in the office

- **Source.** Income, loan payments and expenses recorded on a phone show a chip: **"Phone · S. Silva (Treasurer)"**. Lists gain a **Source** filter: Office or Phone.
- **Pending expenses** show in Expenses with a **Pending approval** status. They are not counted in reports until approved.
- **Loan requests** show their approval progress, for example "1 of 2 approvals: K. Perera ✓". After full approval the request shows **Ready to issue** with an **Issue this loan** button, which opens the existing Issue Loan sheet pre-filled.
- **Reports → Officer activity** (new): a filterable log of all officer actions, by officer, permission, date and amount. It can be exported to PDF and CSV.
- The **desktop app** reads the same tables. The new columns are additive, so its frozen contract is not broken (§8.6).

### 5.8 New committee (elections)

A wizard for the annual general meeting:
1. **Choose the change date.**
2. **Review the outgoing committee.** The wizard lists cash still in custody, open approvals and the drafts they own.
3. **Assign the incoming committee**, one row per role.
4. **Confirm.** This ends all the old terms and starts all the new ones in **one transaction**.
5. **Notify.** Each new officer gets a push: "You are now the Treasurer of &lt;society&gt;".

Open approvals whose approvers have left are re-routed to the new holders of the same roles.

---

## 6. Member app — the officer experience

### 6.1 Navigation

```
Home (officer)                      Officer hub
┌──────────────────────────────┐    ┌──────────────────────────────┐
│ Good morning, Sunil          │    │ ◀  Officer · Treasurer       │
│ ┌──────────────────────────┐ │    │ ▓▓ Acting as Treasurer ▓▓▓▓▓ │
│ │ 🛡 Officer · Treasurer    │ │ ─▶ │ NEEDS YOU                    │
│ │ 3 things need you      › │ │    │ ● 2 loan requests to decide  │
│ └──────────────────────────┘ │    │ ● Cash handover from Ravi    │
│ [membership card]            │    │   Rs. 12,500 to confirm      │
│ Quick actions                │    │ TODAY                        │
│ [Collect] [Pay dues] [Card]  │    │ You collected Rs. 8,750 ·    │
│ …                            │    │ 6 receipts · cash with you   │
└──────────────────────────────┘    │ TOOLS                        │
                                    │ [Collect payment][Loan repay]│
Me → Officer tools ──────────────▶  │ [Society money ][Loans      ]│
Push "Loan request to decide" ───▶  │ [Expenses      ][Members    ]│
                                    │ [Reports       ][Hand over  ]│
                                    └──────────────────────────────┘
```

- **Officer card on Home**, shown only to officers:
  - The first card under the greeting, in the officer accent colour.
  - It shows the role names ("Treasurer", or "Secretary · Attendance helper") and the **Needs you** count. When nothing is waiting it says "All done for today".
  - Tapping it opens the hub.
- **Home quick action.** The officer's most used tool is added as the first quick action: **Collect** for Treasurer and Collector, **Attendance** for Secretary and Attendance helper, **Approvals** for President.
- **Me → Officer tools.** This replaces the current "Society officer" and "Attendance" rows.
- **Pushes.** Every officer push opens the hub, or the item itself. When the phone holds several societies, the app switches to the push's society first, as for minutes pushes.
- **No new tab** (R2-A). If owner testing shows officers want one, a sixth tab can be added later without changing any screen.

### 6.2 Officer hub (`/officer`)

**1. The band at the top:** "Acting as &lt;role&gt;" and the society name. The officer accent is a deep teal, distinct from the member blue; its exact token is in §10.2.

**2. Needs you.** Items come from the server, newest first. Each row has a one-line sentence and an arrow. The kinds of item:
- loan requests waiting for my decision;
- expenses waiting for my approval;
- cash handovers to me;
- member requests (Secretary);
- death payouts to approve;
- "your cash is 4 days old, hand it over" (collectors).

**3. Today.** For collectors:
- what I collected today, as an amount and a receipt count;
- cash with me now.

For the President and Treasurer:
- the society's cash and bank totals;
- today's money in and out.

**4. Tools.** A grid of large tiles, two per row, showing only the permitted tools. The order is fixed by the role so that the top-left tile is the main job. A tool with something waiting shows a count badge.

**5. Lock.** After `officer_idle_lock_minutes` without use, the hub shows a lock screen. Fingerprint, or the app PIN, opens it again. Member screens are not affected.

**States**
- **Loading:** skeleton.
- **Offline:** the cached hub, with the banner "You're offline. Money actions need the internet". Money tiles are dimmed with that sentence, and read-only lists show their last copy with its time.
- **Officer tools switched off:** the hub is not shown.
- **Role just ended:** "Your officer role has ended. Ask the office if this is a mistake", and the hub closes.

### 6.3 Find a member (shared by many tools)

- A search box searching name, society ID and area.
- A **Scan card** button reusing the attendance scanner. It accepts the membership QR only.
- **Recent**: the last 10 members this officer served.
- Each result shows the name, society ID, area, a status chip (Active, In arrears, Deceased) and, with `members.money`, the amount due.

**Member sheet (officer view):**
- the name and society ID;
- Call and WhatsApp buttons, with `members.contact`;
- **What is due**: membership fee months owed with the amount, the loan instalment due split into fine, interest and capital, and other unpaid fines;
- the last three payments;
- buttons for the permitted actions: **Collect**, **Loan repayment**, **Attendance history**.

### 6.4 Collect a payment (`money.collect`)

The flow is find → check → confirm, in six taps or fewer for a regular monthly fee.

```
1 Member          2 What they pay                 3 Confirm               4 Done
┌───────────┐    ┌──────────────────────────┐    ┌──────────────────┐    ┌──────────────────┐
│ Search /  │    │ K. Perera · TES-12        │    │ Take Rs. 1,000   │    │      ✓            │
│ Scan card │ ─▶ │ Membership fee            │ ─▶ │ from K. Perera   │ ─▶ │ Receipt          │
│ Recent…   │    │  Nov 2026 ☑  Dec 2026 ☑   │    │ for Membership   │    │ ER-2026-000145   │
└───────────┘    │  Jan 2027 ☐               │    │ fee Nov–Dec 2026 │    │ Rs. 1,000        │
                 │ + Add fine / other        │    │ Cash · stays     │    │ [Share receipt]  │
                 │ Total      Rs. 1,000      │    │ with you         │    │ [Collect another]│
                 │ Paid by  ● Cash ○ Bank    │    │ [Use fingerprint]│    │ Undo (15 min)    │
                 │ Paper bill no. (optional) │    └──────────────────┘    └──────────────────┘
                 └──────────────────────────┘
```

**Step 2: what they pay**
- **Fee months.** The oldest unpaid months are pre-ticked to match the amount the member usually pays. Ticking a month in the future is allowed up to 12 months ahead. This is a new phone-only limit: the office stores fee months as free text (`income_ledger.months_covered`) and has no limit. The phone writes the same text format, so office lists and receipts read it the same way.
- **Other income types.** Only types that belong to a member (entrance fee, fine, and others the office marks "allowed on phone"). Donations from non-members stay in the office in v1.
- **Paid by**
  - **Cash** goes to the officer's custody wallet.
  - **Bank transfer** goes to the society's bank wallet and asks for the transfer reference. The officer can attach a screenshot.

**Step 3: confirm**
- One sentence saying what will happen.
- A step-up if one is not already fresh (§9.2).

**Step 4: done**
- The e-receipt number and amount.
- **Share receipt**: an image and PDF built with `expo-print` and `expo-sharing`, in the member's language.
- At the same moment the member gets a push: "Payment received: Rs. 1,000 for Membership fee Nov–Dec 2026. Receipt ER-2026-000145", which opens the receipt in their app.
- **Undo** is offered for `officer_undo_minutes`, as long as the cash has not been handed over. After that only the office can void it.

**Errors**
- **Duplicate tap or a retry after a timeout.** The same `client_ref` returns the first result. There is never a double receipt.
- **Month already paid in the office in the meantime.** "November was paid at the office today (receipt 2231). Please check with the member."
- **Custody wallet at its limit.** "You're holding Rs. 50,000. Hand over the cash before collecting more."

### 6.5 Loan repayment (`loans.repay`)

- Start from the member sheet or from a loan in **Loans**.
- **Enter the amount received.** The screen shows the split live: fine first, then interest, then capital, using the **same function** as the office's repayment window.
- The officer can change the split only if the office has turned on "Phone officers may edit the split", which is off by default.
- Confirm, step-up and receipt as in §6.4.
- The member gets a push with the new balance.
- Backdating: allowed up to 7 days, for a payment taken without internet, with the actual date and a note. Older dates need the office.

### 6.6 Decide a loan request (`loans.decide`)

```
┌───────────────────────────────────┐
│ ◀ Loan request · TES-31           │
│ ▓ Acting as President ▓▓▓▓▓▓▓▓▓▓▓ │
│ M. Jayasinghe asks for            │
│ Rs. 50,000  ·  Top up             │
│ "For my daughter's school fees"   │
│ ─ Their record ─                  │
│ Member since 2014 · fees paid to  │
│ Dec 2026 · current loan Rs. 18,200│
│ · never late · guarantors: 2      │
│ Society cash available Rs. 412,000│
│ ─ Approvals (1 of 2) ─            │
│ ✓ S. Silva (Treasurer) 19 Dec     │
│   "Good record"                   │
│ ○ waiting for you                 │
│ [ Reject ]          [ Approve ]   │
└───────────────────────────────────┘
```

- **What the officer sees:**
  - the request;
  - the member's record summary, computed by the server: membership age, fee status, current loans and repayment punctuality, guarantees given;
  - the loan limit headroom (`max_loan_limit`);
  - the society's available cash;
  - the approvals so far, with notes.
- **Deciding.** Approve or Reject, with a note (required for Reject) and a step-up.
- **When the rule is met:**
  - The request becomes **Ready to issue** in the office.
  - The member gets a push: "Your loan request was approved. Please come to the office to collect it", or the society's own text.
- **On rejection:** the member gets the reason.
- **Hidden.** Officers who are the borrower or a guarantor never see the request in Needs you (§4.3).

### 6.7 Society money (`money.view`)

A read-only dashboard:
- **Balances.** Cash box, bank accounts (each one), and cash with officers (each name, with its age).
- **This month.** Money in, money out and the difference, with the last six months as a small bar chart.
- **Fixed deposits.** The total and the next maturity date.
- **Arrears.** The total, with a tap through to the arrears list when the officer has `loans.view` or `members.money`.

The same numbers as the office dashboard, served by the same query.

### 6.8 Expenses (`expenses.record`, `expenses.approve`)

**Record**
- Choose the expense type (only types the office marks "allowed on phone"), the amount and the date (today by default, up to 7 days back).
- Choose who paid:
  - **From my cash**, which comes out of the custody wallet;
  - **From the cash box**;
  - **From the bank**.
- **A photo of the bill is required.** It is shrunk on the phone as for meeting pages, and stored privately.
- For a death benefit, it links to the death case.

**Status**
- Under the approval amount: the expense is recorded at once.
- Over it: the expense is **Pending**. The money is **reserved** but not yet moved.

**Approve.** The approver sees the photo full size, the amount, who recorded it and why. They approve or reject with a reason and a step-up. Once approved, the money moves and the expense counts in reports.

### 6.9 Cash handover (`money.collect` → `cash.receive`)

- **Collector:** opens **Hand over cash** and sees the balance and the receipts that make it up. They choose:
  - **To the Treasurer:** pick the receiver and the amount (all by default). The Treasurer gets a push.
  - **Deposited in the bank:** pick the bank account and the amount, and take a photo of the deposit slip. The Treasurer or the office confirms it.
- **Treasurer:** the item appears in Needs you as "Ravi hands over Rs. 12,500". They count the cash and tap **Received** or **Amount differs**.
  - **Received** moves the money and is logged.
  - **Amount differs** records the actual amount and flags it to the office for follow-up.
- **Expiry.** A handover not confirmed within 24 hours goes back to the collector and is flagged.

### 6.10 Death case (`deaths.report`, `deaths.approve`)

1. **Report.** Choose the deceased: a member or one of a member's dependents (from `dependents`). Enter the date of death, the funeral date and place, and an optional note.
2. **Death notice.** The app prepares a draft death notice using the existing `death` notice type. A Secretary or President with `notices.publish` publishes it, which sends a push to all members. Without that permission, the draft goes to Needs you for someone who has it.
3. **Benefit.** The amount comes from the benefits schedule (`/me/benefits-schedule`). The payout follows the approval rule, then the office pays it, or the Treasurer records it as an expense linked to the case.
4. **Funeral attendance.** An attendance event of type `funeral` can be created from the case in one tap.

### 6.11 Other tools

| Tool | Permission | What it is |
|---|---|---|
| **Members** | `members.view` | The directory (§6.3), with filters for area, status and "in arrears" (with `members.money`). |
| **Loans** | `loans.view` | Lists of active loans, loans in arrears and recently closed loans. The loan detail is read-only, the same view the member has but for any loan. |
| **Requests** | `requests.handle` | Members' correction requests. Reply, mark done or pass to the office. Concerns are never shown (§9.4). |
| **Notices** | `notices.publish` | Write a notice (type, title, text, "show until", optional photo), preview it, then publish to everyone with a push. The officer can also stop a notice early. |
| **Attendance** | `attendance.mark`, `attendance.view` | The existing scanner screens, plus read-only past registers. |
| **Meeting records** | `minutes.manage` | The existing Secretary hub. |
| **Puruka** | `puruka.moderate` | Reported posts first, with the reason; take a post down or bring it back, the same rules as the office's Message Portal → Puruka. Reporters are not named on the phone. Each change is in the officer's own activity. (Built 21 December 2026, with O2.) |
| **Reports** | `reports.view` | Monthly summary, annual summary and arrears as clean phone pages, plus **Share PDF**. |
| **My activity** | every officer | What I did and when, with receipt numbers. Lets an officer answer "did I record that?" |

### 6.12 What the member sees

- **A receipt push** for every payment an officer records, and the receipt in **My Money**, marked "Received by S. Silva (Treasurer)".
- **Loan request updates**, including the approval progress: "1 of 2 officers approved".
- **Society → Officers** (in the existing Society info screen): the current officers, with role and name only. Phone numbers are shown only if the society turns that on.

---

## 7. Approvals

A single approvals engine serves every decision type, so each new kind of decision only adds a rule.

| Kind | Raised by | Default rule (R5) | When fully approved |
|---|---|---|---|
| `loan_request` | A member's loan or top-up request | 2 of President, Treasurer, Secretary | The request becomes **Ready to issue** in the office. The member is told. |
| `expense` | An officer records an expense over Rs. 5,000 | 1 of President, Treasurer, not the recorder | The money moves and the expense counts. |
| `death_payout` | A death case | 1 of President, Treasurer | Ready to pay, in the office or recorded by the Treasurer. |
| `member_change` | `members.propose` | The office applies it (no officer approval) | The office applies the change in one click. |

**Rules**
- **One vote each.** An approver can vote once, cannot change the vote after 15 minutes, and must not be in conflict (§4.3).
- **One rejection is enough.** Any rejection closes the item as Rejected, with the reason.
- **Reminders.** An item older than the rule's reminder time sends one reminder push to the approvers and shows in the office.
- **Office actions.** An office administrator can approve, reject or cancel an item (R9). The log shows "in the office".
- **Rule changes.** Changing a rule affects only new items. Open items keep the rule they started with, stored as a snapshot.

---

## 8. Architecture

### 8.1 Overview

```
 Member app (Android 1.7.0 / 1.6.1, m.esamithi.com)            Office web app / desktop shell
   ├─ member screens (unchanged)                                  ├─ Settings → Officers, Roles, Rules
   └─ /officer hub + tools ──┐                                     └─ existing pages + "Phone" chips
                             │ member token (unchanged)                     │ staff token (unchanged)
                             ▼                                              ▼
 ┌──────────────────────────────────── API (Express, per-tenant DB) ─────────────────────────────────┐
 │ /me/officer/*  ── requireOfficer(perm) ──┐                       /roles /officers /approval-rules │
 │                  (reads roles from DB    │                        /officer-activity  (admin)       │
 │                   on every request)      ▼                                                         │
 │            lib/permissions.js   lib/approvals.js   lib/stepUp.js   lib/officerLog.js               │
 │                                          │                                                         │
 │   one rule book for money ──▶ lib/money/{income,loanPayments,expenses,wallets,receipts}.js        │
 │                               (moved out of routes/*.routes.js; office routes call the same code) │
 │                                          ▼                                                         │
 │   MySQL (one database per samithi): member_roles, roles, role_permissions, approvals,             │
 │   approval_votes, officer_actions, officer_stepups, cash_handovers + additive columns             │
 └──────────────────────────────────────────────────────────────────────────────────────────────────┘
```

### 8.2 Data model — migration `033_officer_roles` (idempotent, additive)

| Table | Columns (main) | Notes |
|---|---|---|
| `roles` | `id`, `code` (unique), `name_en`, `name_si`, `builtin`, `max_holders`, `sort`, `active` | The nine built-in roles are seeded. `code` is stable (`president`, `treasurer`…). |
| `role_permissions` | `role_id`, `permission` (VARCHAR 40), PK on both | Seeded from §4.2. Changes are logged in `officer_actions`. |
| `member_roles` | `id`, `member_id`, `role_id`, `starts_on` DATE, `ends_on` DATE NULL, `area` VARCHAR(80) NULL, `note`, `assigned_by_user_id`, `assigned_by_name`, `assigned_at`, `ended_by_name`, `ended_at`, `end_reason` | Never deleted. Index `(member_id, ends_on)`. `area` is for Collectors (shown, not enforced in v1). |
| `approvals` | `id`, `kind`, `ref_table`, `ref_id`, `amount`, `rule_snapshot` JSON, `status` (open/approved/rejected/cancelled), `raised_by_member_id`, `raised_at`, `decided_at` | `UNIQUE(kind, ref_table, ref_id)`. |
| `approval_votes` | `approval_id`, `member_id` or `user_id`, `role_code`, `vote`, `note`, `voted_at` | `UNIQUE(approval_id, member_id)`. |
| `approval_rules` | `kind`, `roles` JSON, `needed`, `min_amount`, `remind_after_hours` | Seeded with R5. |
| `officer_actions` | `id`, `member_id` NULL, `user_id` NULL, `role_codes`, `permission`, `action`, `ref_table`, `ref_id`, `amount`, `client_ref`, `device_id`, `ip`, `created_at` | Append-only. Never updated or deleted. |
| `officer_stepups` | `id`, `member_id`, `method` (pin/device), `expires_at`, `device_id` | Short-lived. Swept by the existing 12-hour loop. |
| `officer_devices` | `id`, `member_id`, `device_id`, `secret_hash`, `created_at`, `revoked_at` | For fingerprint step-up (§9.2). |
| `cash_handovers` | `id`, `from_wallet_id`, `to_wallet_id`, `amount`, `actual_amount`, `kind` (officer/bank), `slip_file`, `status`, `from_member_id`, `to_member_id`, `created_at`, `confirmed_at` | A confirmed handover writes a normal wallet transfer. |
| `death_cases` | `id`, `member_id`, `dependent_id` NULL, `date_of_death`, `funeral_date`, `place`, `announcement_id` NULL, `benefit_amount`, `status`, `reported_by_member_id` | Links the notice, the approval and the expense. |

**New columns (all nullable, so older code is unaffected)**

| Table | New columns |
|---|---|
| `income_ledger` | `source` ('office'/'phone'), `recorded_by_member_id`, `client_ref` (UNIQUE with `recorded_by_member_id`), `receipt_no` (UNIQUE), `bill_no` |
| `loan_payments` | `source`, `recorded_by_member_id`, `client_ref`, `receipt_no` |
| `expenses` | `source`, `recorded_by_member_id`, `client_ref`, `status` (adds `Pending`), `bill_photo`, `death_case_id` |
| `wallets` | `kind` ('normal'/'custody'), `holder_member_id` |
| `income_types`, `expense_types` | `phone_allowed` TINYINT, default 0 except the membership fee, entrance fee and fine types |
| `member_requests` | `approval_id` |

**Seeding existing data**
- Every user with `society_position` and `member_id` gets a matching `member_roles` row, starting from the date of the matching `officer_events` record, or today if there is none.
- Every member with `app_staff_attendance = 1` gets an **Attendance helper** row.
- The old columns stay and are written in step (§8.6).

### 8.3 Permission check

```js
// server/lib/permissions.js (sketch)
const CATALOGUE = { 'members.view': { risk: 'low' }, 'money.collect': { risk: 'high', stepUp: true }, ... }
async function officerContext(pool, memberId, today = societyToday()) {
  // one query: active member + app access + active terms today + role permissions
  // + setting officer_app_enabled; result cached on req for the rest of the request
  return { roles: ['treasurer'], permissions: Set(...), memberId }
}
function requireOfficer(perm, { stepUp = CATALOGUE[perm].stepUp } = {}) { /* 403 NOT_PERMITTED / FEATURE_OFF / STEP_UP_REQUIRED */ }
```

- **Never in the token.** As with attendance staff and the Secretary, the permission is read from the database on every request. Ending a role takes effect at once.
- **Error codes:**
  - `NOT_OFFICER`
  - `NOT_PERMITTED` (with the permission name)
  - `FEATURE_OFF`
  - `STEP_UP_REQUIRED`
  - `CONFLICT_OF_INTEREST`
  - `CUSTODY_LIMIT`
  - `ALREADY_PAID`
  - `APPROVAL_CLOSED`
- **Existing checks.** `requireAttendanceStaff` and `secretaryPermission` become thin wrappers over `officerContext` (`attendance.mark`, `minutes.manage`), so there is one source of truth.
- **Profile.** `/me/profile` adds `roles: [{code, name}]` and `permissions: [...]`, and keeps `'attendance'` and `'minutes'` in the list for older builds.

### 8.4 One rule book for money (the main dependency)

Before any money tool reaches the phone (release O4), the money logic is moved out of the route files into libraries that **both** the office routes and the officer routes call.

| New library | Moved from | Holds |
|---|---|---|
| `lib/money/income.js` | `routes/income.routes.js` | Validation of member-only types, fee months, wallet balance update, void |
| `lib/money/loanPayments.js` | `routes/loans.routes.js` (`/:id/repay`, payment delete) | Preview split, three-part split, fine handling, replay trigger, bill number |
| `lib/money/expenses.js` | `routes/expenses.routes.js` | Validation, wallet movement, void, pending/approve |
| `lib/money/wallets.js` | `routes/wallets.routes.js` | Transfer, custody wallet creation, handover |
| `lib/money/receipts.js` | new | E-receipt numbers (a per-society counter row, locked `FOR UPDATE`), the receipt payload |

**Rules for this refactor:**
- No change in office behaviour. The existing office tests (server DB tests, web vitest, e2e) must pass **before and after** with no edits to their expectations.
- It ships on its own as release **O1b**, before any phone money feature.

### 8.5 API — officer routes (`/api/v1/me/officer`, member token)

| Method and path | Permission | Purpose |
|---|---|---|
| `GET /me/officer` | any role | Hub: roles, permissions, Needs-you items, Today figures |
| `POST /me/officer/step-up` | any role | `{pin}` or `{device_id, proof}` returns `{expires_in}` |
| `GET /me/officer/members?q=&area=&status=&cursor=` | `members.view` | Directory (fields by permission) |
| `GET /me/officer/members/:id` | `members.view` | Member sheet (+ contacts / + money by permission) |
| `GET /me/officer/members/by-card?code=` | `members.view` | Card scan lookup |
| `POST /me/officer/collections` | `money.collect` + step-up | `{client_ref, member_id, items[], method, reference?, bill_no?}` returns the receipt |
| `DELETE /me/officer/collections/:id` | own record, undo window | Undo |
| `GET /me/officer/loans/:id/repay-preview?amount=` | `loans.repay` | Split preview |
| `POST /me/officer/loan-payments` | `loans.repay` + step-up | Record repayment |
| `GET /me/officer/loans?list=active|arrears|closed` | `loans.view` | Lists |
| `GET /me/officer/approvals?kind=` | any deciding permission | My open items |
| `GET /me/officer/approvals/:id` | by kind | Detail with record summary |
| `POST /me/officer/approvals/:id/vote` | by kind + step-up | `{vote, note}` |
| `POST /me/officer/expenses` (multipart) | `expenses.record` + step-up | Record with bill photo |
| `GET /me/officer/money` | `money.view` | Society money dashboard |
| `GET /me/officer/custody` / `POST /me/officer/handovers` | `money.collect` | My cash and handover |
| `POST /me/officer/handovers/:id/confirm` | `cash.receive` + step-up | Received / differs |
| `POST /me/officer/deaths` | `deaths.report` | Start a death case |
| `POST /me/officer/notices` | `notices.publish` | Publish a notice |
| `GET /me/officer/requests` / `POST …/:id/reply` | `requests.handle` | Member requests |
| `GET /me/officer/reports/:name?period=` | `reports.view` | Monthly, annual, arrears |
| `GET /me/officer/activity` | any role | My activity |

**Office routes (staff token, administrator unless noted)**
- `GET/POST /roles`, `PUT /roles/:id/permissions`
- `GET/POST /officers`, `PATCH /officers/:id/end`, `POST /officers/new-committee`
- `GET/PUT /approval-rules`
- `GET /approvals` (staff), `POST /approvals/:id/decide` (admin)
- `GET /officer-activity` (staff)

**Common rules for all writes**
- `client_ref` makes a retry safe.
- Rate limits per member: 120 writes a minute, 300 collections a day.
- Every write adds a row to `officer_actions` in the **same transaction**.

### 8.6 Compatibility

- **Older app builds.** The server keeps returning `'attendance'` and `'minutes'` in `permissions`, so older builds keep their two tools. Officer pushes have new types (`officer_task`, `approval`, `handover`, `payment_received`); older builds route unknown types to Notices, so nothing crashes.
- **Office users.** `users.society_position` and `members.app_staff_attendance` are **written in step** by the officers library while older office code still reads them. They are removed only after every client is on the new code, and no earlier than three months.
- **Desktop app (frozen contract).** It reads `income_ledger`, `loan_payments`, `expenses` and `wallets`. New columns are nullable, a pending expense is excluded through its `status`, and custody wallets look like normal cash wallets to it.
- **Migrations.** Only additions, and no column is renamed. Migration 033 is safe to run twice.

### 8.7 Member app structure

```
mobile/src/app/officer/
  _layout.tsx            hub stack + idle lock + "Acting as" band
  index.tsx              hub (Needs you, Today, Tools)
  members/index.tsx      directory + scan       members/[id].tsx  member sheet
  collect/[memberId].tsx collect flow (steps)   receipt/[id].tsx  receipt + share
  repay/[loanId].tsx     loan repayment
  approvals/index.tsx    approvals/[id].tsx
  money.tsx  loans.tsx  expenses/new.tsx  handover.tsx  deaths/new.tsx
  notices/new.tsx  requests.tsx  reports/[name].tsx  activity.tsx
mobile/src/lib/officer.ts    useOfficer() → { roles, can(perm), hub }, step-up helper
mobile/src/ui/officer/*      Tile, ActingBand, ConfirmSheet, AmountField, MemberPicker
```

- **`can(perm)`** comes from `/me/officer`. It is used only to **hide** things; the server decides.
- **Existing screens** (`attendance/*`, `meeting-records/*`) stay where they are and are opened from hub tiles.
- **No new native modules.** The app uses `expo-camera` (scan), `expo-image-picker` (bill and slip photos), `expo-local-authentication` and `expo-secure-store` (fingerprint step-up), and `expo-print` and `expo-sharing` (receipts). All are already in `mobile/package.json`. So everything ships **over the air** to 1.7.0 (branch `ota-1.7.0`) and 1.6.1 (branch `ota-1.6.1`), after `fingerprint:compare` on each.
- **m.esamithi.com.**
  - Step-up uses the PIN only (no fingerprint in the browser).
  - Card scan is replaced by search where the browser has no QR scanning.
  - Receipts are shared through the browser's share sheet.

---

## 9. Security and privacy

### 9.1 Threats and answers

| Threat | Answer |
|---|---|
| A phone is lost or stolen while an officer is signed in | The hub locks after 10 minutes. Money and approvals need the PIN or fingerprint. The office can **end the role** (takes effect at once) and **sign out the member everywhere**, using the existing refresh-token revocation. |
| A collector keeps the cash | The member gets a receipt push at the moment of payment, so the member is the check. Cash sits in a named custody wallet with an age alert and a limit. The Treasurer confirms each handover, and differences are flagged to the office. |
| An officer approves their own loan or a friend's | Conflict rules (§4.3) block approving one's own loan or one where they are a guarantor. Two different approvers are needed. Every vote is logged with the role and device. |
| An officer pays a fake expense | A bill photo is required, a second officer approves over Rs. 5,000, and the office can void it. All of it is in the activity log. |
| Privacy of members' data | Field-level rules (§9.3). No NIC on the phone, ever. Phone numbers only with `members.contact`. The officer views send no data the screen does not show. |
| A tampered or modified app | Every rule is enforced in the server. The app's `can()` only hides buttons. |
| Mistakes by older or new officers | Plain-sentence confirms, undo within 15 minutes, voids in the office, and "My activity". |

### 9.2 Step-up confirmation

- **PIN.** `POST /me/officer/step-up {pin}` checks the member's app PIN with the existing hash and the existing lockout counter, then creates an `officer_stepups` row valid for **5 minutes**. Money and approval routes require a valid, unexpired step-up for this member.
- **Fingerprint on Android.**
  1. On first use, the app creates a random device secret.
  2. It stores the secret in `expo-secure-store` with `requireAuthentication: true`, so reading it needs the fingerprint.
  3. It registers the secret's hash with the server (`officer_devices`), after a PIN step-up.
  4. Each step-up then reads the secret with the fingerprint and sends `{device_id, proof}`.

  The office can revoke devices. The step-up is never kept longer than 5 minutes, and ending a role deletes the officer's step-ups and devices.
- **The idle lock** of the hub is a separate thing on the phone only. It is for privacy on the screen and does not replace the server's step-up.

### 9.3 Field visibility

| Field | Member (own) | `members.view` | + `members.contact` | + `members.money` | Office |
|---|---|---|---|---|---|
| Name, society ID, area, status | ✓ | ✓ | ✓ | ✓ | ✓ |
| Phone, address line | ✓ | | ✓ | | ✓ |
| NIC | ✓ (masked) | | | | ✓ |
| Dues, fee months, loan balance, arrears, payments | ✓ | | | ✓ | ✓ |
| Dependents (names only) | ✓ | Death case flow only | | | ✓ |
| Concerns sent to the office | ✓ (own) | | | | ✓ |

### 9.4 Concerns stay with the office

The "Report a concern" channel may be about an officer. It is therefore **never** shown to any role on the phone, and `requests.handle` covers only correction requests.

### 9.5 Privacy page

The privacy page needs a new section, "Officers of your samithi". It explains:
- what officers can see;
- that payments taken by an officer are recorded with their name;
- that every officer action is logged.

The text is updated in English and Sinhala before release O2.

---

## 10. Non-functional requirements

### 10.1 Performance and reliability

- **Speed.** The hub opens in under 1.5 s on 3G from a warm cache. Member search results come in under 500 ms for a 3,000-member society.
- **Collection.** It completes in under 3 s after the confirm, on 3G.
- **No double records.** Every write is idempotent (`client_ref`). A receipt number is never reused or skipped visibly. Numbers come from a locked counter, so voided receipts keep their numbers.
- **Server-side time.** All dates and times are in Sri Lanka time (UTC+05:30), decided on the server. The phone clock is never trusted.

### 10.2 Look and accessibility

- **eSamithi Calm tokens** (`docs/MOBILE-APP-REDESIGN-REQUIREMENTS.md`) in light and dark, plus one new **officer accent**: deep teal `#0F766E` light / `#2DD4BF` dark. It is checked for 4.5:1 contrast against the band text.
- **Size and reading aids.** Tiles at least 64 dp tall, and text up to 200 % without clipping. TalkBack labels state the role ("Collect payment, Treasurer tool").
- **Sinhala first.** Every string is in English and Sinhala (Appendix C). Amounts use `Rs.` with grouping, as today.

### 10.3 Observability

- **Errors.** Officer route errors reach the existing client-error log, with the permission and the error code.
- **Super-admin panel.** It gains a per-society count of officers, phone collections and approvals, for support.

---

## 11. Notifications

| Type | To | Text (English; Sinhala in Appendix C) | Opens |
|---|---|---|---|
| `officer_role` | The new officer | "You are now the Treasurer of &lt;society&gt;" | Officer hub |
| `approval` | Approvers | "Loan request from M. Jayasinghe, Rs. 50,000, needs your decision" | The item |
| `approval_result` | The member | "Your loan request was approved / not approved: &lt;reason&gt;" | Requests |
| `payment_received` | The member | "Payment received: Rs. 1,000 for Membership fee Nov–Dec. Receipt ER-2026-000145" | The receipt |
| `handover` | The receiver | "Ravi hands over Rs. 12,500. Please confirm" | The item |
| `cash_age` | The collector, the Treasurer | "Rs. 8,750 has been with you for 4 days. Please hand it over" | Hand over |
| `officer_daily` (optional, Treasurer) | The Treasurer at 20:00 | "Today: 14 receipts, Rs. 23,500 by 3 officers" | Society money |

All pushes carry `sam` (the society), as minutes pushes do. Web push is used for m.esamithi.com.

---

## 12. What from the office comes to the phone

| Office feature | On the phone? | Why |
|---|---|---|
| Members list and detail | ✓ Read only (+ propose a change) | Officers need to find and call members. Editing records stays in the office to keep one clean source. |
| Income (member payments) | ✓ Collect | The main field job. |
| Income from non-members, donations | Later | Rare. Needs a guest flow. |
| Loan repayments | ✓ | The main field job. |
| Issue a loan / top-up | Approve only (R4) | A cash payout needs the office's controls. |
| Expenses | ✓ Record + approve | Bills happen at funerals and events. |
| Wallets and transfers | Custody handover only | The cash box and bank remain office tasks. |
| Fixed deposits, assets | Totals only | Rare and office-only. |
| Notices | ✓ Publish | Death notices at night are the most urgent. |
| Member requests | ✓ Corrections (concerns stay with the office) | |
| Attendance | ✓ (existing) | |
| Meeting records | ✓ (existing) | |
| Reports | ✓ Read and share | Officers bring numbers to meetings. |
| Settings, types, users, roles | ✗ | Office set-up. Done rarely and best done on a big screen. |
| Puruka moderation | ✓ Hide reported posts | |

---

## 13. Release plan

Each release can be used on its own and is tested on the testbed (TES-5155) and **prodtest (PRO-2547)** before production. It never touches the real samithi's data for tests. Production goes live only after the owner says go, with a full database backup first.

| Release | Scope | Ships |
|---|---|---|
| **O0** | This document and the mockups approved; decisions R1–R12 answered | — |
| **O1** | **Foundation.** Migration 033 (roles, terms, permissions, actions log, seeding of existing positions and attendance staff); `lib/permissions.js`; Settings → Officers, member page Roles card, role editor; `/me/profile` roles; Officer hub with **existing tools only** (attendance, meeting records) and **My activity**; new-officer push | API, web, OTA ×2, member web |
| **O1b** | **One rule book.** Move money logic into `lib/money/*` with no change in office behaviour; all existing tests green | API only |
| **O2** | **Read-only officer views.** Members directory and member sheet, Society money, Loans lists, Reports with Share PDF, Society → Officers for members, privacy page update | API, OTA ×2, member web, privacy page |
| **O3** | **Decisions.** Approvals engine and rules page; loan request decisions; correction requests; notices from the phone; death case and death notice; **past attendance registers**, read only (`attendance.view`) | API, web, OTA ×2, member web |
| **O4** | **Money in the field.** Step-up (PIN + fingerprint); collections with e-receipts; loan repayments; custody wallets, handovers, cash alerts; member receipt push; office "Phone" chips and filters; officer activity report | API, web, OTA ×2, member web |
| **O5** | **Money out.** Expenses with bill photo and approval; death benefit payout approval; Treasurer daily summary; New committee wizard | API, web, OTA ×2, member web |
| **O6** (later) | Custom roles; offline collection queue; Collector areas enforced; non-member income; optional Officer tab | — |

### 13.1 Release O1 as built (20 December 2026)

What O1 actually contains, where it differs from the plan above:

- **Migration 033 creates only four tables:** `roles`, `role_permissions`, `member_roles` and `officer_actions`. The other tables and columns in §8.2 and Appendix B arrive with the release that first needs them (approvals in O3, custody wallets and handovers in O4, death cases in O3), each in its own migration.
- **Terms end straight away.** Ending a role sets `ended_at` now and `ends_on` to today or an earlier date. Future end dates and future start dates are refused (`END_IN_FUTURE`, `START_IN_FUTURE`).
- **Both old places stay in step.** The Users dialog still sets Society Positions, and Members → App → "Attendance staff" still works. Each change there gives or ends the matching role, and each role change under Officers updates them. Only one Secretary is still allowed.
- **The Officer tools switch** (`officer_app_enabled`, off by default) controls only the new role permissions. The two tools officers already had keep working with the switch off: attendance marking for attendance staff, and meeting records for the Secretary. So turning O1 on changes nothing for a society until an administrator turns the switch on.
- **Older app builds keep working.** `/me/profile` keeps its `permissions` list (`attendance`, `minutes`), now worked out from roles too, and adds `roles` and `officer_permissions`.
- **Phone:** the teal Officer card on Home, the Officer hub (Acting as, Today's events, the tools), one "Officer tools" row in Me in place of the separate Secretary and Attendance rows, and the "You are now …" push opening the hub. **My activity moves to O2.**
- **Not built yet:** the PIN or fingerprint step and the idle lock (R6) arrive with the first money action in O4, as planned.

### 13.2 Release O1b as built (20 December 2026)

- **Moved, word for word:** `lib/money/income.js`, `expenses.js`, `wallets.js` and `loanPayments.js` (preview, record and undo a repayment, with the date, overpay and split-by-hand rules), plus `lib/money/common.js` for the shared error and rupee helpers. The office routes now only open the transaction and call these. Every error message and status code is unchanged.
- **`lib/money/receipts.js` waits for O4.** It is new behaviour (e-receipt numbers), not a move, so it ships with the first phone money action.
- **New safety net:** `server/test/money.db.test.js` (8 tests) pins income, expenses and wallets as they behaved before the move: amounts, wallet balances, every refusal and its exact message. It passed before the move and passes after it, unchanged. The loan payment tests (22) also pass unchanged.
- Office behaviour is the same. Only the API changes, and no migration is needed.

### 13.3 Release O2 as built (20 December 2026)

- **Server:** `GET /me/officer/members`, `/members/:id`, `/members/by-card`, `/loans`, `/loans/:id`, `/money`, `/reports/:name` (monthly, annual, arrears) and `/activity`, plus `GET /me/society-officers` for every member. All are read-only.
- **Same numbers as the office.** The report and dashboard queries moved, word for word, into `lib/reports.js`; the office routes and the phone routes both call it. The officer loan view is the borrower's own loan view (`getLoanView`), and running loans are brought up to date before they are shown, as in the office.
- **Field rules.** The NIC, date of birth and address are never sent. A phone number is sent only with `members.contact`, and what is owed, overdue and fee status only with `members.money`. The arrears report drops phone numbers without `members.contact`.
- **Member sheet "Last payments":** the member's last three payments, counting income (fees, donations and so on) and loan repayments, including catch-up repayments typed in at migration. A repayment shows once, at its full amount.
- **Phone:** the hub gains Members, Loans, Society money, Reports (Month, Year and Arrears, with Share as PDF) and My activity. Society information gains "Society officers" (name and role) for every member, shown only when the society's officer switch is on. The loan screen is shared with the borrower's own, without "Increase my loan" and without opening a payment.
- **Changed from the plan:**
  - finding a member by scanning the card on the phone waits for O4; the server route is ready;
  - the directory has no area filter or column, because the member register has no area (area is kept only on a Collector's role);
  - My activity, moved from O1, is in this release.
- **Tests:** `server/test/officerViews.db.test.js` (7 tests) covers permissions with the switch off and on, field rules and no NIC, the sheet, the loan lists, the loan view against the borrower's own, money and reports against the office's own numbers, activity, and Society officers.
- **Privacy page:** updated with what officers see on the phone (§2 and §4 of the page).
- **Found after release (21 December 2026):**
  - Puruka moderation and past attendance registers were in §6.11 and §12 but in no release. Puruka moderation was built on 21 December 2026 and ships with the O2 update (API route `/me/officer/puruka`, phone tool "Puruka"); past attendance registers are in O3.
  - Office Settings → Officers marks each permission that has no phone screen yet with "Not in the app yet", so a ticked box that does nothing on the phone is not mistaken for a fault. On the phone today: `members.view`, `members.contact`, `members.money`, `loans.view`, `money.view`, `reports.view`, `attendance.mark`, `minutes.manage`.

### 13.4 Before money goes live

**Before money goes live (O4), one pilot month in one society:**
- the office counts every phone receipt against the cash handed over;
- the owner signs off before the feature is switched on for other societies.

---

## 14. Testing and acceptance

### 14.1 Server DB tests (`server/test/officers.db.test.js` and friends)

- **Permissions**
  - Role union, start and end dates in Sri Lanka time, the feature switch, an inactive member, app access off.
  - Ending a role refuses the very next request.
  - Every permission key in every route has a test that a role without it gets `NOT_PERMITTED`.
- **Conflicts and approvals**
  - Own payment, own loan, guarantor, recorder = approver, the same person voting twice: all refused.
  - Approvals: 2-of-3 rule, one rejection closes the item, the rule snapshot is kept when rules change, office override, re-routing after a new committee.
- **Money**
  - **Same results as the office:** for a table of loans, a repayment through the officer route and through the office route gives identical splits and balances.
  - Collections: fee months, already-paid conflict, idempotent retry, receipt number sequence under 20 parallel requests, undo window, custody limit.
  - Handover: confirm, differs, expiry. Wallet balances are always consistent.
- **Security**
  - Step-up: PIN expiry after 5 minutes, device proof, lockout shared with sign-in.
  - Field visibility: no NIC in any officer response (a schema test).
  - Every write has exactly one `officer_actions` row.
- **Compatibility**
  - Seeding from `users.society_position` and `app_staff_attendance`.
  - The old columns are kept in step.
  - `/me/profile` keeps `'attendance'` and `'minutes'` for older builds.

### 14.2 Office web

- **Vitest:** the Officers tab, the assign dialog with the max-holders replacement, the end-role dialog with the custody warning, the role grid, the rules page.
- **e2e on the testbed:**
  - assign a role, then see the tool in the member web app;
  - end the role, then confirm the tool is refused;
  - a phone collection then appears with a "Phone" chip;
  - a loan request approved twice then shows Ready to issue.

### 14.3 Member app

- The design gates (contrast, type, motion, tokens) pass for the new screens.
- The e2e suite on m.esamithi.com (testbed), using test officers:
  - the hub;
  - a collection with a receipt;
  - an approval vote;
  - a handover;
  - the lock after idle time.
- **The owner's device test on a real Android phone:**
  - fingerprint step-up;
  - card scan;
  - receipt sharing to WhatsApp;
  - pushes opening the right screen in the right society.

### 14.4 Acceptance criteria

1. An administrator assigns the Treasurer role to a member. After the next refresh, that member sees the Officer card on Home and the Treasurer tools, and nothing else is different for them.
2. A member with no role sees exactly today's app.
3. Ending the role makes the next officer request fail with a clear message, and the hub disappears.
4. A Collector records a two-month fee in 6 taps or fewer. The member's phone gets the receipt push within 10 seconds, and the office shows the income with "Phone · &lt;name&gt; (Collector)".
5. The same loan repayment entered on the phone and in the office gives the same fine, interest and capital split.
6. A loan request needs two different approvers. The borrower's guarantor cannot see it in Needs you. When both approve, the office sees Ready to issue.
7. Cash from a phone collection is in the collector's custody wallet. It reaches the cash box only after the Treasurer confirms the handover.
8. No officer screen or response contains an NIC number.
9. Every officer write appears in Reports → Officer activity with the officer, role, time and device.
10. Everything works in Sinhala and English, in light and dark, at 200 % text, on 1.6.1, 1.7.0 and m.esamithi.com.

---

## 15. Risks

| Risk | Likelihood | Answer |
|---|---|---|
| The refactor of the money logic changes office behaviour | Medium | O1b ships alone, with existing tests unchanged plus same-result tests (§14.1) |
| Officers find the tools confusing | Medium | One hub, only permitted tiles, plain-sentence confirms, owner test with a real Treasurer before O4 goes wide |
| Cash goes missing | Low–Medium | Receipt push to the member, custody wallets, handover confirmation, limits, age alerts, activity log |
| An old phone runs an old build | High | The server keeps the old permission names; unknown pushes go to Notices |
| Sinhala wording unclear | Medium | Native speaker check of Appendix C before O1 |
| Google Play policy for apps showing loans | Low | The app serves members of a closed society and does not offer loans to the public. The Play listing's data-safety form is updated for officer data (contacts visible to officers) |
| More data on officers' phones | Medium | Nothing private is stored on the phone beyond React Query memory and the cached hub. The receipt images are shared only by the officer's choice |

---

## Appendix A — Office feature list compared, by role (quick view)

| Job | President | Treasurer | Secretary | Collector |
|---|---|---|---|---|
| See members | ✓ | ✓ | ✓ | ✓ |
| Call members | ✓ | ✓ | ✓ | ✓ |
| Take payments | | ✓ | | ✓ |
| Loan repayments | | ✓ | | ✓ |
| Decide loan requests | ✓ | ✓ | ✓ | |
| Society money | ✓ | ✓ | | |
| Record expenses | | ✓ | | |
| Approve expenses | ✓ | ✓ | | |
| Confirm cash handovers | | ✓ | | |
| Notices | ✓ | | ✓ | |
| Death case | ✓ | | ✓ | |
| Attendance | | | ✓ | |
| Meeting records | | | ✓ | |
| Reports | ✓ | ✓ | ✓ | |

## Appendix B — Migration 033 checklist

*As built in O1, migration 033 does steps 1 (only `roles`, `role_permissions`, `member_roles`, `officer_actions`), 3 (roles and permissions; no approval rules yet), 4 and 5 (only `officer_app_enabled`). The other steps move to the migrations of the releases that need them (§13.1).*

1. Create `roles`, `role_permissions`, `member_roles`, `approval_rules`, `approvals`, `approval_votes`, `officer_actions`, `officer_stepups`, `officer_devices`, `cash_handovers`, `death_cases` (IF NOT EXISTS).
2. Add the nullable columns of §8.2, each guarded by an `INFORMATION_SCHEMA` check, as migrations 026–032 do.
3. Seed the nine roles, their default permissions and the default approval rules (INSERT IGNORE).
4. Seed `member_roles` from `users.society_position` + `member_id`, and from `members.app_staff_attendance`.
5. Seed the settings of §5.4, with `officer_app_enabled` = 0.
6. Set `phone_allowed` = 1 on the membership fee, entrance fee and fine income types.

## Appendix C — Words (English and Sinhala, to be checked by a native speaker)

| English | Sinhala |
|---|---|
| Officer | නිලධාරී |
| Officer tools | නිලධාරී මෙවලම් |
| Acting as Treasurer | භාණ්ඩාගාරික ලෙස ක්‍රියා කරයි |
| President | සභාපති |
| Vice President | උප සභාපති |
| Secretary | ලේකම් |
| Assistant Secretary | සහකාර ලේකම් |
| Treasurer | භාණ්ඩාගාරික |
| Assistant Treasurer | සහකාර භාණ්ඩාගාරික |
| Committee member | කාරක සභික |
| Collector | මුදල් එකතු කරන්නා |
| Attendance helper | පැමිණීම සටහන් කරන්නා |
| Needs you | ඔබගේ අවධානයට |
| Collect payment | ගෙවීමක් භාරගන්න |
| Loan repayment | ණය ආපසු ගෙවීම |
| Approve / Reject | අනුමත කරන්න / ප්‍රතික්ෂේප කරන්න |
| Cash with me | මා අත ඇති මුදල් |
| Hand over cash | මුදල් භාර දෙන්න |
| Received | ලැබුණා |
| Society money | සමිතියේ මුදල් |
| Report a death | මරණයක් දන්වන්න |
| Receipt | රිසිට්පත |
| Ready to issue | නිකුත් කිරීමට සූදානම් |
| Confirm with fingerprint | ඇඟිලි සලකුණෙන් තහවුරු කරන්න |
| Payment received | ගෙවීම ලැබුණා |
| Your officer role has ended | ඔබගේ නිලධාරී භූමිකාව අවසන් වී ඇත |

## Appendix D — Your request, line by line

| What you asked | Where it is answered |
|---|---|
| A role-based system | §3, §4 (permissions, nine built-in roles, rules) |
| Treasurer, President, etc. manage their work on the phone | §6 (hub and tools), §12 (what comes to the phone) |
| Office staff give the permission and make someone President, Treasurer | §5.1–§5.3 (Officers tab, member Roles card, role editor), §5.8 (new committee) |
| Those members see extra features of their role | §1.4 rule 3, §6.2, §8.3 |
| Attendance marking | §6.11, existing screens reused |
| Loan management | §6.5 (repayments), §6.6 (decisions), §6.11 (loans lists), §7 |
| Other options from the office web app | §6.4 (payments), §6.7 (money), §6.8 (expenses), §6.10 (deaths), §6.11 (notices, requests, reports), §12 |
| A powerful requirements document with suggestions and dependencies | Whole document. Suggestions: cash custody (§5.6, §6.9), approvals (§7), step-up (§9.2), death case (§6.10), new committee (§5.8), activity log (§5.7). Dependencies: §8.4, §8.6, §13 |
| Don't complicate the mobile app; simple access | §1.4 design rules, §6.1 (no new tab, one door), §6.2 (only permitted tiles) |
| UI/UX design | §1.4, §6 wireframes, §10.2, and the mockups |
| Architecture | §8 |
