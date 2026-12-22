# eSamithi — Main Website (esamithi.com) Requirements

**Status:** Approved 10 Dec 2026 with every default decision (§0.1, §19) · S0 mockups made · **Date:** 10 December 2026  
**Owner:** Sachira · **Applies to:** a new `site/` project (the public website at esamithi.com and www.esamithi.com), plus small additions to `server/` (enquiry and public stats endpoints) and `deploy/prod/` (nginx and TLS).  
**Visual mockups:** <https://claude.ai/artifact/GudT8B23KK71DtQQx2VfyG> (private until shared from its Share menu). Home (desktop and phone width, English and Sinhala), Office app page, Member app page and Book a demo. All of them are clickable.  
**Related:**
- `ESAMITHI-FEATURE-GUIDE.html`: the source of truth for every feature claim on the site.
- `MOBILE-APP-REDESIGN-REQUIREMENTS.md`: the eSamithi Calm tokens the site's design system grows from.
- `MEMBER-PWA-REQUIREMENTS.md`: m.esamithi.com, which the site links iPhone users to.
- `SUPER-ADMIN-PANEL-REQUIREMENTS.md`: the onboarding wizard that turns a website enquiry into a live society.
- `docs/promo-video/`: the finished office web app film and member app film, with their posters.

---

## 0. Summary

eSamithi has a working product but no home of its own:
- **esamithi.com** points to the production server, which answers with a bare "eSamithi" placeholder page over plain HTTP. HTTPS on the bare domain fails because there is no certificate for it.
- The product is described only on the Azyntra company site (azyntra.io/products/esamithi), next to ERP, POS and AI products.
- The Play Store privacy link lives at api.esamithi.com/privacy.

This document specifies **esamithi.com: the product's own main website**. It has to do four jobs:

1. **Win new societies.** A Secretary, Treasurer or President who has never seen eSamithi should understand in under a minute what it replaces (the member register, receipt books, loan ledger, cash book and attendance sheets), trust it with their society's money and records, and ask for a demo or a start.
2. **Bring members to the app.** A member who hears "install eSamithi" at a meeting should land on the site, see their language, and reach Google Play or the iPhone web app in one tap.
3. **Be the front door for existing users.** Officers find "Sign in to the office" (app.esamithi.com). Members find "Open member app". Everyone finds help, the desktop app, privacy and child safety, and support on WhatsApp.
4. **Make the brand feel modern and trustworthy.** The owner asked for a site that is **very human and interactive**, with **futuristic, modern colours and UI/UX**. This document turns that into concrete design rules (§7), interactions (§8) and limits that keep it fast on a budget Android phone on 4G in a village (§11).

**The design idea in one line:** *"Paper to light."* The site opens with the familiar world of the society: the hall, the receipt book, the ledger. As the visitor scrolls, that world turns into calm, glowing digital surfaces in the eSamithi blue-to-teal gradient. Real people (the village members photo, real meeting scenes) sit next to futuristic glass and aurora effects, so the site feels advanced but never cold.

**Recommended build** (§10):
- A static-first site (Astro, with small script "islands" for the interactive parts; see §10.1 for what was built).
- English and Sinhala from day one, and Tamil in a later phase.
- Served from the production nginx with its own certificate.
- One new public API endpoint for enquiries.
- No cookies, so no cookie banner.

### 0.1 Owner decisions (10 Dec 2026: all defaults accepted)

| # | Decision | Decided (the recommended default) |
|---|---|---|
| D1 | Show prices on the site? | **No numbers at launch.** Show "Plans for every size of society" with a "Get a price" form, until a price list is approved. |
| D2 | Languages at launch | **Sinhala and English**, with Sinhala as the default for Sri Lankan visitors. Tamil in phase S5. |
| D3 | Where the site is hosted | **The production server**, as a separate nginx site serving static files. A free static host is the alternative (§10.4). |
| D4 | Can a society start on its own (self sign-up)? | **No.** At launch the site collects an enquiry, and the operator creates the society with the existing onboarding wizard. |
| D5 | Live public numbers (societies, members, receipts)? | **Off** until the owner approves exact figures. When on, show rounded totals only, never any society's name. **Update 18 Dec 2026:** the owner approved fixed figures (15 samithis, 2,000+ members). The home page shows them in an "eSamithi today" band that counts up, from `site/src/data/stats.ts`, with "As of December 2026". No live endpoint. |
| D6 | "Ask eSamithi" chat assistant on the site | **Phase S5**, built on Azyntra's own AI Chat Bot and answering only from the feature guide and FAQ. |
| D7 | Testimonials and photos of real societies | **Only with written consent** from the people shown and their society committee. |
| D8 | Where privacy and child-safety pages live | **Move them to esamithi.com/privacy and /child-safety**, and keep the old api.esamithi.com links working with permanent redirects. |

---

## 1. Goals, success measures and non-goals

### 1.1 Goals and how we'll measure them

| Goal | Measure (first 90 days after launch) |
|---|---|
| Visitors understand the product fast | At least 60 % of home-page visitors scroll past the "What it replaces" section, or play a video. |
| More societies ask to start | Demo or enquiry form sent by at least 3 % of visitors who reach the pricing or "Get started" page. |
| Members reach the app easily | At least 40 % of visitors on the Member app page tap a store or web-app button. |
| The site is fast in villages | Largest Contentful Paint under 2.5 s at the 75th percentile on mobile (real-user data, §11). |
| Officers stop asking "what's the link?" | "Sign in" is the most-clicked header item among returning visitors. |
| Search finds us | First page of Google for "eSamithi", "සමිති මෘදුකාංගය" and "welfare society software Sri Lanka" within 90 days. |

### 1.2 Non-goals for the first release

- No online payment or subscription checkout.
- No self-service society creation (decision D4).
- No member sign-in on the website itself. Signing in happens in the apps.
- No public forum or comments.
- No blog engine with a database. Articles are files in the repository (§12).
- No copy of the office app's features running against real data. Every demo uses made-up data (§8.2).

---

## 2. Who visits, and what they came for

| Visitor | Typical situation | What they need from the site | Main call to action |
|---|---|---|---|
| **Society officer evaluating** (Secretary, Treasurer, President) | Often 45–70 years old and Sinhala-first. Holds the paper books and is worried about change. May be on a phone shown to them at a meeting. | "What does it do? Is it hard? Is our money and data safe? What does it cost? Can someone help us move our old books?" | **Book a free demo** / **Talk on WhatsApp** |
| **Committee member or younger helper** | The one who "knows computers", asked to look into it. | Feature detail, videos, the security story, the desktop app, a hands-on demo. | **Try the interactive tour**, then **Get started** |
| **Society member** | Was told about the app at a meeting, or got a link on WhatsApp. | Install in one tap, in their language. What they'll see, whether it's safe, what to do on an iPhone. | **Get it on Google Play** / **Open on iPhone** |
| **Existing officer** | Needs the office app, a receipt reprint, help, or the desktop app. | The sign-in link, help articles, support contact, what's new. | **Sign in to the office** |
| **Advisers** (rural development officers, NGO field staff, federations of societies) | Recommends tools to many societies. | Credibility, a printable leaflet, a contact for groups of societies. | **Contact us about several societies** |
| **Google Play reviewers, regulators, journalists** | Checking policy pages and the company behind the app. | Privacy, child safety, terms, company details. | Footer links |

**Design consequence:** the site must work for someone who is unsure with technology and reads Sinhala. Big tap targets, plain words, no jargon ("database", "cloud", "multi-tenant") in headlines, and videos with on-screen Sinhala text.

---

## 3. Brand and voice

- **Name:** eSamithi. Never "E-Samithi" or "eSamiti". The Sinhala reading is ඊ-සමිති where a reading is shown.
- **Line:** "Welfare societies, without the paper books." In Sinhala: "කඩදාසි පොත් නැති සමිතියක්." *(Native check needed.)*
- **Voice:** warm, plain and respectful, like a helpful younger relative who explains things patiently. Short sentences. Speak to the society ("your samithi", "ඔබේ සමිතිය"), not to "users".
- **Proof over promises:** every claim must be true today and traceable to the feature guide. No invented customer numbers, ratings or awards. "Trusted by thousands" is banned until it is true and the owner approves the figure.
- **Made in Sri Lanka by Azyntra:** say it clearly in the footer and on the About page, with a link to azyntra.io.
- **Respect for the subject:** funeral assistance, hospital assistance and deaths are part of a welfare society's life. Treat them with dignity: no playful animation on those topics, and no stock photos of grief.

---

## 4. Site map and navigation

### 4.1 Site map (launch, phases S1–S3)

| Path (English) | Sinhala path | Page | Phase |
|---|---|---|---|
| `/` | `/si/` | Home | S1 |
| `/office` | `/si/office` | The office web app (and desktop app) | S1 |
| `/members-app` | `/si/members-app` | The member app (Android, iPhone web app) | S1 |
| `/features` | `/si/features` | All features, filterable | S2 |
| `/features/<slug>` | `/si/features/<slug>` | One page per feature area: members, income and receipts, expenses, loans, financial hub, reports, attendance, meetings (agendas and minutes), notices and messages, Puruka exchange, membership card | S2 |
| `/security` | `/si/security` | Security and privacy, explained simply | S1 |
| `/pricing` | `/si/pricing` | Plans (decision D1) | S2 |
| `/get-started` | `/si/get-started` | How a society starts, including moving from paper (Migration Mode) | S1 |
| `/demo` | `/si/demo` | Book a demo / enquiry form | S1 |
| `/tour` | `/si/tour` | The interactive product tour (§8.2) | S3 |
| `/download` | `/si/download` | Every way to get eSamithi: Play, iPhone web app, office app, desktop app | S1 |
| `/help` | `/si/help` | Help centre: getting-started guides, FAQs, videos | S2 |
| `/help/<slug>` | `/si/help/<slug>` | One help article | S2 |
| `/whats-new` | `/si/whats-new` | Release notes in plain words | S3 |
| `/stories` | `/si/stories` | Society stories, only with consent (decision D7) | S4 |
| `/about` | `/si/about` | Why eSamithi exists, the Azyntra team, contact details | S1 |
| `/contact` | `/si/contact` | WhatsApp, phone, email, form | S1 |
| `/privacy` | `/si/privacy` | Privacy policy, moved from api.esamithi.com (decision D8) | S1 |
| `/child-safety` | `/si/child-safety` | Child safety standards, moved from api.esamithi.com | S1 |
| `/terms` | `/si/terms` | Terms of use *(new text, needs legal review)* | S2 |
| `/leaflet` | `/si/leaflet` | The printable leaflet as a PDF, for advisers | S2 |
| `/404` | — | Friendly not-found page in both languages | S1 |

**Paths:** English pages have no prefix and Sinhala pages are under `/si/`. Tamil is added later under `/ta/`. Slugs stay in English in every language, so links shared on WhatsApp never break.

### 4.2 Header

- **Left:** eSamithi logo (links to Home).
- **Centre (desktop):** Office app · Member app · Features ▾ · Pricing · Help.
- **Right:** a language switch (**සිං | EN**), **Sign in ▾** (Office: app.esamithi.com · Members: m.esamithi.com or the Play app), and the primary button **Book a demo**.
- **Mobile:** logo, language switch, and a menu button. The menu opens as a full-screen glass sheet with large rows, and "Book a demo" and "WhatsApp us" pinned at the bottom.
- The header turns from transparent to frosted glass after 24 px of scroll, and hides on scroll-down and returns on scroll-up (mobile only).
- **"Features ▾"** opens a mega-menu with an icon and one line for each feature area, plus the two films.

### 4.3 Footer

Four columns, then a bottom strip:
- **Product:** Office app, Member app, Desktop app, Features, Pricing, What's new.
- **Get started:** Book a demo, Get started, Moving from paper, Interactive tour, Leaflet.
- **Help:** Help centre, FAQ, Contact, WhatsApp 077 349 2658.
- **Company:** About, Azyntra (azyntra.io), Privacy, Child safety, Terms.
- **Bottom strip:** © Azyntra Technologies, "Made in Sri Lanka 🇱🇰", the language switch, and the Google Play badge.

### 4.4 Always-available helpers

- A **floating WhatsApp button** (bottom right, 56 px), opening `wa.me/94773492658` with a prefilled message in the page's language: "Hello, I'd like to know about eSamithi for our society."
- A **"Back to top"** control that appears after two screens of scroll.

---

## 5. Page requirements

Each page lists its purpose, its sections in order, and acceptance criteria (AC). Every section exists in Sinhala and English.

### 5.1 Home

**Purpose:** in one scroll, take a stranger from "what is this?" to "I want a demo", and a member to the app.

| # | Section | Content and behaviour |
|---|---|---|
| H1 | **Hero** | A big headline: "Your samithi, without the paper books" / "කඩදාසි පොත් නැති ඔබේ සමිතිය".<br>A sub-line: "Members, money, loans and meetings in one place, in Sinhala and English, on the office computer and every member's phone."<br>Two buttons: **Book a free demo** (primary) and **Watch the 90-second film** (opens the video in a lightbox).<br>A small link: "Are you a member? Get the app →".<br>**Visual:** a slowly drifting aurora field (blue → teal) behind a 3D-tilted laptop showing the office dashboard and a phone showing the member Home. The devices respond to the pointer (or to the device tilting on phones, only with permission and when motion is allowed). |
| H2 | **"What it replaces"**, the signature moment | Five paper objects sit in a row: member register, receipt book, loan ledger, cash book and attendance sheet. As the visitor scrolls, each one **turns into its digital screen**: the page "lifts", dissolves into light particles, and settles as a glass card showing the matching eSamithi screen. Each card has one line, for example "Receipt book → a printed or WhatsApp-ready receipt in seconds". On reduced motion, the before and after are shown side by side with a simple fade. |
| H3 | **Two apps, one society** | A split view. **Office**: a laptop with the web app and desktop app, and "for the Secretary and Treasurer". **Members**: a phone with the member app, and "for every member, on their own phone". A live line joins them: when you tap "Record income" on the laptop, a notification drops onto the phone ("Contribution received · Receipt sent"), showing that the two halves are connected. |
| H4 | **Feature tiles** | 8 to 10 tiles in a bento grid (different sizes): members, receipts, loans with interest and fines, financial hub, reports and annual accounts, attendance by membership card, meeting agendas and minutes, notices, Puruka exchange, Sinhala and English. Hovering or tapping a tile plays a 3–6 s silent loop cut from the real films. Each tile links to its feature page. |
| H5 | **The films** | The office web app film (2 min 13 s) and the member app film (1 min 56 s; both remade 21 December 2026), with posters. Videos load only when played. The 16:9 version plays on wide screens and the 9:16 version on phones. Includes the music credit line (§9.4). |
| H6 | **"Your money is safe here"** | Three trust cards: each samithi has its own separate database; protected sign-in that locks after wrong passwords; every screen and printed document in Sinhala and English. A link to Security. |
| H7 | **Real people** | The village members photo (already approved for azyntra.io) with a short caption. Replaced by real stories once consent is in place (D7). |
| H8 | **How to start, in 3 steps** | 1 Your society gets its own space · 2 We help you move your paper books across · 3 Members install the app. A link to Get started. |
| H9 | **Members' corner** | "Already a member?" Google Play badge, "On iPhone? Open m.esamithi.com", and a QR code on desktop for scanning with a phone. |
| H10 | **FAQ (short)** | 6 questions, as an accordion, marked up with FAQPage data. |
| H11 | **Final call** | A big gradient band: "Let's put your samithi on eSamithi", with **Book a demo** and **WhatsApp us**. |

**AC-H1:** On a 360×740 phone, the headline, sub-line and primary button are visible without scrolling, in both languages.
**AC-H2:** The hero's text, buttons and a static device image appear before any animation code loads. The page works with JavaScript off.
**AC-H3:** The H2 transformation runs at ≥ 50 fps on a mid-range 2022 Android phone, or falls back automatically to the simple version (§11.3).
**AC-H4:** Every feature claim on the page maps to a section of the feature guide (the content checklist in Appendix C).

### 5.2 Office app page (`/office`)

- **Hero:** the office dashboard in a browser frame, with "Open the office app" (app.esamithi.com) and "Book a demo".
- **A guided "day in the office" story,** scroll-driven, with five steps taken from the web film:
  - find a member
  - record a contribution and print the receipt
  - take a loan repayment
  - mark attendance at a funeral or meeting
  - post a notice
- The step's screen stays pinned while the text scrolls. Each step can be opened in the interactive tour (§8.2).
- **Highlights:** printed receipts and documents in English or Sinhala, Migration Mode, the annual statement, role-based sign-ins (admin, staff, view-only), keyboard shortcuts and the command palette.
- **Desktop app:** Windows and macOS downloads, with the version number, file size and a SHA-256 checksum, plus "What's the difference from the browser?".
- **AC-O1:** The "Open the office app" button goes to app.esamithi.com in the same tab, and is labelled as leaving the site.

### 5.3 Member app page (`/members-app`)

- **Hero:** a phone mockup showing the member Home, with the Google Play badge, "On iPhone? Open the web app" and a QR code on desktop.
- **"What you'll see":** a horizontal swipe carousel of real screens: Home, contributions, loans and dues, receipts, notices, meeting agendas and minutes, the membership card, Puruka exchange, and settings for comfort (large text, dark mode, language).
- **The membership card moment:** a 3D card that turns over as you drag it, showing the front (name, society, member number) and the back (QR for attendance). It uses made-up demo data only.
- **iPhone section:** a step-by-step "Add to Home Screen" guide with short looping clips, linked to m.esamithi.com.
- **Safety for members:** members see only their own money and their society's notices; nothing is sold; data is not shared with advertisers. Links to Privacy and Child safety.
- **Help:** "I can't sign in", "I changed my phone", "Who do I ask for my PIN?" (answer: your society's office).
- **AC-M1:** On Android, the Play badge opens the Play Store app directly (`market://` with an https fallback). On iPhone, the iPhone section shows first and the Play badge is shown smaller.

### 5.4 Feature pages (`/features`, `/features/<slug>`)

- **The index** is a filterable grid. Filters: For the office · For members · Money · Meetings · Communication.
- **Each feature page has:**
  - the problem in paper terms ("The receipt book runs out, gets wet, and nobody can find last year's")
  - how eSamithi solves it, in 3 to 5 steps, with real screenshots or short clips
  - "Good to know" rules (for example: payments can be entered on their real date, receipts can be reprinted, an undo needs a reason)
  - related features
  - the call to action
- **The loans page** gets an **interactive loan explainer** (§8.4).
- **The meetings page** shows the agenda → suggestions → meeting → minutes → attendance journey as a timeline.
- **AC-F1:** Feature pages are generated from one content file per feature (§12). Adding a feature never needs layout code.

### 5.5 Security and privacy (`/security`)

Written for a Treasurer, not an engineer. Each point is a plain-language statement, with a "More detail" expander for technical readers:
- **Separate space per society.** Each samithi has its own database.
- **Protected sign-in.** Lockouts, session expiry, and roles that limit what each person can do.
- **Every change is recorded,** with who and when, for example for loan corrections and undos.
- **Backups.** Describe the backup schedule exactly as it runs in production; the owner confirms the wording.
- **Where data is kept.** Hosting location, stated only once confirmed.
- **What members can and can't see.**
- **Sri Lanka's Personal Data Protection Act (No. 9 of 2022),** and how a society or member can ask for their data or its deletion.

**AC-S1:** No security claim appears without the owner's sign-off on its exact wording (tracked in Appendix C).

### 5.6 Pricing (`/pricing`)

Depends on decision D1.
- **Default at launch:** three cards (Small society · Growing society · Federation / many societies). Each lists what's included, has **no price**, and ends with "Get a price". The form asks for the member count and pre-fills it.
- **Every plan includes:** the office app, the member app for every member, Sinhala and English, help moving from paper, and WhatsApp support.
- **A "What does it cost us now?" helper** (optional, S3): the visitor enters the receipt books per year, hours a month spent on accounts, and printing costs, and sees a plain estimate of yearly paper cost and time. The assumptions are visible and can be edited. It never compares itself to a named competitor.
- **When prices are approved:** they are shown in LKR, with a monthly/yearly switch that slides smoothly, and a short "what counts as a member" note.

### 5.7 Get started (`/get-started`)

- A **3-step timeline**:
  1. A short call or demo.
  2. We set up your society's space and officer sign-ins (the existing onboarding wizard).
  3. Move your records (Migration Mode), then invite members.
- **"Moving from paper" detail:** what to prepare (member list, opening balances, current loans and their figures), how starting figures work, and that payments in the starting figures are protected.
- **A downloadable checklist** (PDF, Sinhala and English).
- **A "Readiness check" quiz** (§8.5) that ends in a personalised plan and a pre-filled enquiry.

### 5.8 Demo and enquiry (`/demo`, `/contact`)

**Form fields:**
- Your name
- Your role in the society (choice list)
- Society name
- District (choice list of the 25 districts)
- Approximate number of members
- Phone (required, Sri Lankan format with a hint)
- WhatsApp same as phone? (switch)
- Email (optional)
- Preferred language
- Preferred time for a call
- Message (optional)

**Rules:**
- **No account is created.** The enquiry is stored by the new `POST /public/enquiries` endpoint (§10.3) and appears in the operator console.
- **The owner is alerted** on the existing push or email channel *(channel to confirm)*.
- **Success screen:** "Thank you, we'll call you within one working day", plus a WhatsApp button for anyone who doesn't want to wait.
- **Spam protection:** a hidden honeypot field, a timing check, per-IP rate limits, and Cloudflare Turnstile only if spam appears (it's off by default because of privacy and weight).
- **AC-D1:** A failed submission keeps everything typed, and says why in plain words in the page's language.
- **AC-D2:** The form works without JavaScript. It falls back to a plain POST and a server-rendered thank-you page.

### 5.9 Download (`/download`)

One page with every entry point, **auto-highlighting the right one for the visitor's device**:

| Visitor's device | Shown first |
|---|---|
| Android | Google Play |
| iPhone | The m.esamithi.com web app, with steps |
| Windows / macOS | The desktop app and the browser link |

Every option shows its version and last update date. These are read at build time from a small `releases.json` that the release scripts update.

### 5.10 Help centre (`/help`)

**Categories:** Getting started · Office app · Member app · Money and receipts · Loans · Meetings · Account and sign-in · Privacy.

**Articles:**
- Written in Markdown in the repository.
- Each article shows its language, last-updated date, an estimated reading time, and "Was this helpful? 👍 👎". The vote is anonymous and counted without cookies.
- **Search across help, features and FAQ.** It runs fully in the browser from a prebuilt index (Pagefind), works in Sinhala, and needs no server.
- **Launch set (S2):** about 20 articles, converted from the feature guide's sections (signing in, recording income, printing receipts, loan repayments, attendance, notices, the member app's first sign-in, changing language, the iPhone web app).

### 5.11 What's new (`/whats-new`)

- Plain-language release notes, newest first, tagged **Office**, **Member app** or **Desktop**.
- They come from the same notes used for app update announcements.
- The newest entry can show as a small "New: …" pill in the header for 14 days.

### 5.12 About, legal and errors

- **About:** why eSamithi exists (the paper-book problem in Sri Lankan villages), the Azyntra team, company registration details, and contact.
- **Privacy and Child safety:** the current text moves here unchanged, and gets a "Last updated" date.
  - `api.esamithi.com/privacy` and `/child-safety` return **301** to the new pages, and keep working forever because the Play listing points to them.
  - The Play listing is then updated to the new URL.
- **Terms:** new. Needs legal review before launch, and the page is not linked until it is approved.
- **404:** "This page went missing, like a receipt in an old book", with search and the main links.

---

## 6. Language and localisation

- **Sinhala and English are equal.** Every page, image text, form message, error, video caption and meta description exists in both.
  - The language switch keeps the visitor on the same page.
  - The choice is remembered in `localStorage`, never in a cookie.
- **First visit:** if the browser prefers Sinhala (`si`), or the visitor's IP is in Sri Lanka and the browser language isn't English, show a one-time, non-blocking bar: "සිංහලෙන් බලන්නද?" with **Yes** and **No**. Never redirect automatically, because search engines and shared links must get the page they asked for.
- **Fonts:**
  - **Inter** (Latin) and **Noto Sans Sinhala** (Sinhala), both self-hosted, with font subsets and `font-display: swap`.
  - Sinhala body text gets a line-height of at least 1.7 and is never letter-spaced.
  - Headlines never use a font without Sinhala glyphs on Sinhala pages.
  - Tamil (S5): Noto Sans Tamil.
- **Numbers and dates:** currency is "Rs 1,500.00" or "රු. 1,500.00". Dates use the Sri Lankan style (10 December 2026 / 2026 දෙසැම්බර් 10).
- **Native review:** every Sinhala string is checked by a native speaker before launch. The film captions written in December still need this check too.
- **Search engines:** `hreflang` pairs on every page (`en-LK`, `si-LK`, `x-default` → English).

---

## 7. Visual design: "Calm Aurora"

The owner asked for **futuristic, modern** colours and UI. The risk is a site that looks like a crypto launch and scares a 60-year-old Treasurer. So the system is **futuristic in light, depth and motion, but calm and readable in text and layout.** It extends the eSamithi Calm tokens used in the apps, so the site and the products feel like one family.

### 7.1 Colour

| Token | Value | Use |
|---|---|---|
| `--brand-blue` | `#2B5BFF` | Primary buttons, links, gradient start |
| `--brand-teal` | `#00CDB8` | Gradient end, success highlights, glows |
| `--grad-brand` | `linear-gradient(120deg, #2B5BFF 0%, #00CDB8 100%)` | Primary button fill, headline highlight words, final call band |
| `--night-950` | `#060B1A` | Dark sections (hero, "What it replaces") |
| `--night-900` | `#0B1230` | Dark surfaces |
| `--ink` | `#0F172A` | Body text on light |
| `--ink-2` | `#3B4657` | Secondary text |
| `--paper` | `#F7F9FC` | Light sections |
| `--glass` | `rgba(255,255,255,.06)` on dark · `rgba(255,255,255,.72)` on light, with a 16–24 px backdrop blur and a 1 px border at `rgba(255,255,255,.12)` | Cards, header, menus |
| `--aurora-violet` | `#7C5CFF` | Accent glow only, never for text |
| `--warm` | `#FFB547` | Rare human-warmth accent: the "real people" section, festive banners |
| `--danger` / `--ok` | Calm tokens | Form errors and success |

**Rhythm:** pages alternate **night** sections (the futuristic stage for product visuals) and **paper** sections (calm reading). A typical page is about 40 % night and 60 % paper.

**Contrast:** body text is at least 4.5:1, and large text at least 3:1, on every surface, including glass over any part of the aurora. Glass cards behind text get a solid fallback when backdrop blur isn't supported.

**Theme:** the site follows the system light or dark setting, and offers a toggle. In dark mode, paper sections become `--night-900` and the aurora dims.

### 7.2 Type

- **Display:** Inter 700–800 at `clamp(2.25rem, 6vw, 4.5rem)`, letter-spacing −0.02em (Latin only). Sinhala display uses Noto Sans Sinhala 700 at a size about 8 % smaller, with no negative tracking.
- **Gradient text** is allowed for one or two highlight words per headline (for example "**without the paper books**"), never for whole paragraphs.
- **Body:** 18 px on desktop and 17 px on mobile. Line length 60–72 characters.
- **Numbers** in demos use tabular figures.

### 7.3 Surfaces, depth and shape

- **Radii:** 12 px for controls, 20 px for cards, 28 px for hero devices.
- **Elevation:** soft, large-radius shadows tinted blue (`0 24px 60px -20px rgba(43,91,255,.35)`), never grey drop shadows.
- **Glass cards:** a 1 px inner highlight on the top edge and a slow light sweep on hover.
- **Gradient borders:** a 1 px gradient border appears on focused and hovered cards.
- **Grid and grain:**
  - A very faint dot grid on night sections (the futuristic "blueprint").
  - A 2–3 % film-grain overlay to avoid banding in gradients.
- **Device frames:** a laptop, a phone and an Android tablet, drawn in CSS/SVG (no heavy 3D models at launch), with real screenshots inside.

### 7.4 Imagery

- **Real photography of Sri Lankan society life:** the hall, the meeting, members with phones. Use the approved village members photo. New shoots need consent (D7).
- **Product screenshots** come from the local demo society used for the films. **Never from a real society.**
- **Illustration:** simple line icons (the same set as azyntra.io), plus light-particle and aurora effects. No cartoon mascots.

### 7.5 Motion principles

1. **Motion explains.** Every animation shows a cause and its effect (paper → screen, laptop → phone notification). Nothing moves just to decorate the reading text.
2. **Fast and soft:** 200–400 ms for UI, 600–1200 ms for storytelling. Easing is `cubic-bezier(.2,.8,.2,1)`.
3. **One hero moment per screen.** Never two big animations in view at once.
4. **Reduced motion is a first-class version, not an afterthought** (§11.3).

---

## 8. Interactive experiences ("human and interactive")

Each experience has a clear purpose, a fallback, and a size budget. **P1** means launch (S1–S2). **P2** means S3–S4. **P3** means later or optional.

| # | Experience | Purpose | Priority |
|---|---|---|---|
| X1 | **Paper → light transformation** (Home H2) | Shows instantly what eSamithi replaces | P1 |
| X2 | **Interactive product tour** | Lets officers "use" the office app safely | P2 |
| X3 | **Laptop ↔ phone live link** (Home H3) | Shows the two apps are connected | P1 |
| X4 | **Loan explainer** | Makes interest and fines understandable | P2 |
| X5 | **Readiness check quiz** | Turns a curious visitor into a qualified enquiry | P2 |
| X6 | **3D membership card** | A memorable, tactile moment for members | P1 |
| X7 | **Pointer- and tilt-reactive aurora** | The "futuristic" feel, alive but quiet | P1 |
| X8 | **Feature tiles with live loops** | Shows real screens without reading | P1 |
| X9 | **Instant language switch with text morph** | Shows bilingual support as a feature | P1 |
| X10 | **Paper cost helper** (Pricing) | Makes the value concrete | P3 |
| X11 | **"Ask eSamithi" assistant** | Answers questions 24/7 from approved content | P3 (decision D6) |
| X12 | **Scroll-driven "day in the office" story** (`/office`) | A narrative of the web app | P1 |

### 8.1 X1, Paper → light (signature)

- **Built with** CSS scroll-driven animations where supported, and a small IntersectionObserver + `requestAnimationFrame` path elsewhere.
- **Particles:** a canvas layer of 400 particles at most, and none on low-end devices (§11.3).
- **Interaction:** each object can also be tapped to flip it between paper and digital, so it works without scrolling, and with a keyboard (Enter or Space).
- **Screen readers:** the sequence is announced as a list of five "before and after" pairs.

### 8.2 X2, Interactive product tour (`/tour`)

- **What it is:** a **scripted, clickable copy of key office screens**: dashboard, member search, record income → receipt, loan repayment, attendance marking.
  - Built from static screenshots and HTML hot-spots, or from light HTML reproductions.
  - **It is not the real app, and calls no API.**
  - All data is the made-up "Sarana Welfare Society" from the films.
- **The guide:** a friendly step card ("Tap **Record income** to take Kamal's subscription") with a glowing pulse on the next target, plus Back, Skip and Restart.
- **The visitor types for real:** in the record-income step they enter an amount and see a receipt preview with their amount in Sinhala or English. This is the "human" moment.
- **The end:** "You just recorded a payment and printed a receipt. That's how easy it is." Then **Book a demo**.
- **Analytics:** a step-completion event for each step (§13).
- **AC-X2:** The whole tour works on a 360 px phone (the screens scale and pan), and with a keyboard only.

### 8.3 X3, Laptop ↔ phone live link

When the visitor presses **Record payment** on the laptop mockup:
- a receipt slides out of the laptop;
- a light pulse travels along a curved line to the phone;
- the phone shows a push notification banner, then the member's updated contribution total.

The visitor can repeat it with different amounts. Reduced motion: the result changes immediately and is announced.

### 8.4 X4, Loan explainer (feature page, Loans)

- **Inputs:** sliders for the loan amount and number of months. The interest-rate and fine settings are shown as "set by your society".
- **The chart:** a monthly schedule that grows bar by bar as the visitor slides. A "What if a payment is late?" toggle adds the fine.
- **It must use the same rules as the product's loan engine.** To keep them in step, export a small pure function from the server's loan library (or a shared package) with unit tests. The website must never show a schedule the product would calculate differently.
- **Label:** "An example. Your society's own rules apply."

### 8.5 X5, Readiness check

- **Six questions,** one per screen, with large tappable answer cards:
  - number of members
  - books in use today
  - loans: yes or no
  - who will run the office
  - members with smartphones (roughly)
  - when you'd like to start
- **The result:** a personalised 3-step plan, with an estimate of setup time *as a range, with its assumptions visible*, and "Send this plan to us". That opens the demo form pre-filled.
- **Nothing is sent** until the visitor presses send.

### 8.6 X6, 3D membership card

- **Interaction:** drag or swipe to rotate. On hover (desktop) it tilts 8° at most, with a light sheen moving across the surface. It flips on tap.
- **Built with** CSS 3D transforms only (no WebGL), and it stays under 15 KB.
- **The QR** on the back encodes `https://esamithi.com/members-app`, never a real member ID.

### 8.7 X7, Aurora field

- **Built as** a fragment shader on a small, downscaled WebGL canvas (rendered at ½ or ⅓ resolution and scaled up), drifting at roughly 0.05 Hz. It is lazy-loaded after the first paint.
- **It reacts gently** to the pointer position, and to device orientation (only after a tap, and only when motion is allowed).
- **When it pauses:** when off-screen (IntersectionObserver) or when the tab is hidden.
- **Fallback:** a static CSS gradient image for reduced motion, the Save-Data header, a low-end device, or no WebGL.

### 8.8 X9, Language switch

Switching language keeps the scroll position on the same section. Headlines cross-fade, letter by letter, in a 300 ms "morph" (reduced motion: instant). The new language's URL is pushed to history.

### 8.9 X11, "Ask eSamithi" (decision D6, P3)

- **Behind a button**, never a pop-up that opens itself.
- **Built on** Azyntra's AI Chat Bot.
- **It answers only from** the feature guide, help articles, FAQ and pricing text, in Sinhala or English, and links its sources.
- **For anything about a specific society, account, money or PIN:** "Please contact your society's office or WhatsApp us".
- **Shown as** "AI assistant – answers may be imperfect".
- **Conversations:** kept for 30 days for quality review, with no personal data asked for. This needs a privacy-page update first.

---

## 9. Content requirements

### 9.1 Sources of truth

| Content | Source | Owner |
|---|---|---|
| Feature claims | `docs/ESAMITHI-FEATURE-GUIDE.html` | Product (Sachira) |
| Screenshots and clips | The local demo society film kit (`docs/promo-video/web-video/film-kit`, the app-video kit) | Product |
| Security wording | Production configuration, confirmed by the owner | Owner |
| Prices | Approved price list (D1) | Owner |
| Legal text | Existing privacy and child-safety pages; new terms need review | Owner / legal |
| Release notes | App version announcements | Product |

### 9.2 Claims policy

- No feature is described unless it is live in production on the day the page is published.
- "Coming soon" items are allowed only on a single "On the way" list with no dates, and only if the owner approves each line.
- No numbers about customers, members or money unless decision D5 approves them.

### 9.3 Photos of real people

- Need written consent from each person shown, and a note of which pages use them.
- Faces are not blurred where consent is given (as with the azyntra.io photo).
- Children are never shown.

### 9.4 Music and media credits

The films use "Follow The Sun" by Luke Bergs & Waesto (freetouse.com). Its credit line must appear under each video player as the licence requires (the exact text is in `film-kit/music/MUSIC-LICENCE.txt`).

### 9.5 Launch copy deck

A shared sheet with every string in English and Sinhala (Tamil later), keyed by page and section. Appendix B has a first draft of the home page.

---

## 10. Technical architecture

### 10.1 Stack (recommended)

> **As built in S1 (10 Dec 2026).** Three changes from the table below, all to keep pages lighter on budget phones:
> - **Islands are plain TypeScript** `<script>` blocks inside Astro components, not React. No framework runtime ships to the browser.
> - **Styling is one plain CSS file** (`site/src/styles/global.css`) holding the Calm Aurora tokens, plus scoped styles per component, instead of Tailwind.
> - **Animation is CSS** plus small scripts that honour the three motion levels (full, lite, still), instead of the Motion library.
>
> The form also goes **site → nginx `/api/enquiries/` → control plane `/pa/public/enquiries`** (no CORS needed), not to api.esamithi.com. Desktop release details are read from the live update feed at build time, with `site/src/data/releases.json` as the fallback. **Email alerts for new enquiries are not built yet:** no mail (SMTP) service is set up, so enquiries appear only in the operator console for now.

| Part | Choice | Why |
|---|---|---|
| Framework | **Astro** (current major), static output | Pages are plain HTML by default and fast on weak phones. Interactive parts load only where used ("islands"). |
| Interactive islands | **React** + TypeScript | The same language as `web/` and `mobile/`, so the team already knows it. Calm tokens can be shared. |
| Styling | **Tailwind CSS v4** with the Calm Aurora tokens as CSS variables | Matches the web app. Tokens live in one file shared with the leaflet and Azyntra pages where possible. |
| Animation | CSS scroll-driven animations + **Motion** (the framer-motion library) for islands | Small and accessible (it respects reduced motion). |
| WebGL | A hand-written shader for the aurora (about 4 KB), no three.js at launch | Keeps the bundle small. A three.js device scene is a P3 option. |
| Search | **Pagefind** | Static, supports Sinhala, no server. |
| Images | Astro image pipeline → AVIF/WebP, responsive `srcset`, blurred placeholders | Speed on 4G. |
| Video | Self-hosted MP4 (H.264) + WebM, `preload="none"`, posters; HLS only if traffic grows | No YouTube embed on load (privacy and weight). An optional "Watch on YouTube" link. |
| Content | Markdown/MDX + JSON in `site/src/content/` with typed collections | Changes go through git, review and CI. No database. |
| Forms | Astro endpoint → `POST https://api.esamithi.com/api/v1/public/enquiries` | One small, rate-limited public endpoint (§10.3). |

### 10.2 Repository layout

```
site/
  astro.config.mjs        # i18n: en (default, no prefix), si (/si/), ta later
  src/
    content/              # features/, help/, whats-new/, faq/, stories/ (md, en + si)
    i18n/                 # en.json, si.json (UI strings)
    components/           # Header, Footer, DeviceFrame, GlassCard, VideoPlayer, …
    islands/              # PaperToLight, ProductTour, LoanExplainer, ReadinessQuiz,
                          # MemberCard3D, Aurora, LiveLink, LangSwitch
    pages/                # [...lang]/index.astro, office.astro, …
    styles/tokens.css     # Calm Aurora tokens
  public/                 # fonts/, media/, releases.json, leaflet pdf
  tests/                  # Playwright e2e + visual, axe, Lighthouse CI config
```

`site/` gets its own `package.json` and lockfile, and has no dependency on `web/` or `mobile/` at runtime. Shared logic (for example, the loan schedule for X4) comes from a small `shared/` package with its own tests.

### 10.3 Server additions (small)

- **`POST /api/v1/public/enquiries`** (control plane, not tenant)
  - **Body:** the §5.8 fields plus `lang`, `source_page`, `utm_*` and `quiz_result?`.
  - **Validation:** strict, with Sri Lankan phone normalisation.
  - **Limits:** 5 per IP per hour, a honeypot, and the time from form render ≥ 3 s.
  - **Storage:** a new `public_enquiries` table in the platform DB.
  - **Response:** `201 {id}`.
  - **Operator console:** shows a new **Enquiries** list with statuses (New, Contacted, Demo booked, Society created, Not now) and a "Create society from this enquiry" button that pre-fills the onboarding wizard.
- **`GET /api/v1/public/stats`** (only if decision D5 is approved)
  - Returns rounded, cached (1 hour) totals: societies, members, receipts this year.
  - No tenant names, no per-society figures.
- **CORS:** only `https://esamithi.com` and `https://www.esamithi.com`.
- **`releases.json`:** written by the existing release and announce scripts at deploy time (version, date, file sizes and checksums for the desktop app).

### 10.4 Hosting, domains and TLS (decision D3)

- **Default:** serve `site/dist` as static files from the production nginx, in a new `esamithi-site.conf`.
  - `esamithi.com` is canonical. `www.esamithi.com` returns 301 to it.
  - It replaces today's catch-all placeholder.
- **TLS:** a Let's Encrypt certificate for `esamithi.com` and `www.esamithi.com`, following the pattern of `enable-api-tls.sh`, with auto-renewal.
  - HSTS starts at 1 week and rises to 1 year with `includeSubDomains` **only after** checking that every subdomain (app, m, api, console, testbed) serves HTTPS.
- **DNS:** add a `www` A record (today it resolves to nothing). The apex record already points to 141.147.75.132.
- **Caching:**
  - Hashed assets: `Cache-Control: public, max-age=31536000, immutable`.
  - HTML: `no-cache` with ETag.
  - Compression: Brotli and gzip.
- **Alternative:** a free static host with a global CDN (for example Cloudflare Pages). It's faster abroad and keeps marketing traffic off the production server, but it's another account to manage. The default keeps everything in one place.
- **Deploy:** `deploy/prod/deploy-site.sh` builds, uploads to a new release folder, switches a symlink, and smoke-tests key URLs. It runs only after the owner says go, the same as every other production deploy.

### 10.5 Relationship with azyntra.io

- azyntra.io/products/esamithi stays. It becomes a short summary that links to esamithi.com as "Visit the eSamithi website".
- The canonical product content lives on esamithi.com, so the two pages don't compete in search. The Azyntra page keeps its own canonical URL, but its copy is shorter and different.

---

## 11. Performance, devices and graceful degradation

### 11.1 Budgets (per page, mobile, on first load)

| Metric | Budget |
|---|---|
| LCP (75th percentile, real users) | ≤ 2.5 s |
| INP | ≤ 200 ms |
| CLS | ≤ 0.05 |
| JavaScript before interaction | ≤ 70 KB gzipped (the aurora and islands load after) |
| Total JavaScript on Home | ≤ 180 KB gzipped |
| Fonts | ≤ 120 KB (subsetted Inter + Noto Sans Sinhala) |
| Hero image | ≤ 120 KB AVIF |
| Lighthouse (mobile) | Performance ≥ 90, Accessibility 100, Best practices ≥ 95, SEO 100 |

### 11.2 Test devices

- A budget Android phone (2 GB RAM, Chrome, Android 10+).
- A mid-range Android phone.
- An iPhone with Safari (iOS 16+).
- Windows Chrome/Edge, and macOS Safari/Chrome.
- 360 px to 2560 px wide.
- Network: "Fast 4G" and "Slow 3G" throttling.

### 11.3 Three experience tiers, chosen automatically

| Tier | When | What runs |
|---|---|---|
| **Full** | A capable device, motion allowed, no Save-Data | Everything, including the WebGL aurora and particles |
| **Lite** | `navigator.deviceMemory ≤ 2`, `hardwareConcurrency ≤ 4`, a dropped-frame detector trips, or Save-Data is on | CSS gradients instead of WebGL, no particles, simpler transitions |
| **Still** | `prefers-reduced-motion: reduce`, or the visitor turns off "Motion" in the footer | No movement beyond fades of 150 ms or less. Every story shown as static before/after pairs. All content still reachable. |

A footer toggle, **"Motion: Full / Lite / Off"**, lets anyone choose a tier, and remembers the choice.

---

## 12. Content management

- **Content lives in Markdown/MDX files** under `site/src/content/`, with typed frontmatter (title, description, language pair id, updated date, related features).
- **Editing:** the owner or a writer edits on GitHub, a pull request builds a **preview URL** (a GitHub Action uploading to a preview folder or Pages), and merging to `main` deploys only after the owner's go.
- **Every page has a language twin.** CI fails if an English page has no Sinhala twin (or the twin is marked `draft: true`).
- **"Updated" dates** come from the content, not the build time.
- **A later option** (not v1): a git-based CMS (for example Decap or Keystatic) so non-technical staff can edit text in a browser.

---

## 13. Analytics, privacy and consent

- **Tool:** self-hosted, cookie-free analytics (**Umami** or **Plausible CE**) on the production server under `stats.esamithi.com`, or the hosted Plausible service. **No Google Analytics, no Meta pixel, no third-party trackers.**
- **No cookies at all**, so no cookie banner is needed. Language and motion choices are stored in `localStorage`.
- **Events:**

| Event | Properties |
|---|---|
| `cta_click` | `which` (demo, whatsapp, play, iphone, office_signin, desktop_download), `page`, `lang` |
| `video_play` / `video_complete` | `film` (office, member), `format` |
| `tour_step` / `tour_complete` | `step` |
| `quiz_complete` | `members_band`, `start_when` |
| `enquiry_submitted` | `role`, `members_band`, `lang` (no names or phone numbers) |
| `lang_switch` | `from`, `to` |
| `motion_tier` | `full`, `lite`, `still` (automatic or chosen) |
| `help_vote` | `article`, `helpful` |

- **Real-user speed data:** Core Web Vitals sent to the same analytics tool, sampled at 25 %.
- **Privacy page update:** say what the website itself collects (enquiry form data, cookie-free statistics) and keep it separate from what the apps collect.
- **PDPA:** enquiry data is kept for 24 months, then deleted unless the society became a customer. Any visitor can ask for their enquiry to be deleted by WhatsApp or email.

---

## 14. Search, sharing and discoverability

- **Per page:** a unique title and description in each language, written by hand and never auto-generated.
- **Structured data:**
  - `Organization` (Azyntra) and `WebSite` with SearchAction.
  - `SoftwareApplication` ×2: the office app as `BusinessApplication` (web, Windows, macOS) and the member app as `FinanceApplication` (Android, Web).
  - `FAQPage`, `VideoObject` (both films, with posters and durations), `BreadcrumbList` and `HowTo` (Get started).
  - Pricing gets `Offer` only after D1.
- **Sitemaps:** `sitemap-index.xml` with language alternates, and `robots.txt`. Submit to Google Search Console and Bing Webmaster.
- **Sharing:** Open Graph and Twitter cards with designed 1200×630 images per page and language (generated at build time from templates). WhatsApp previews are tested, because WhatsApp is the main way links travel in societies.
- **Keywords to cover naturally:**
  - Sinhala: සමිති මෘදුකාංගය, මරණාධාර සමිතිය, සුබසාධක සමිතිය, සමිති ගිණුම්, සාමාජික ලියාපදිංචිය
  - English: welfare society software Sri Lanka, death donation society app, samithi management system
- **Short links** for printed material: `esamithi.com/app` → Play (with fallback), `esamithi.com/iphone` → m.esamithi.com, `esamithi.com/office` stays the office page, and `esamithi.com/wa` → WhatsApp. The leaflet QR codes use these.

---

## 15. Accessibility

- **WCAG 2.2 AA throughout,** checked with axe in CI (zero violations) and by hand with TalkBack, VoiceOver and keyboard only.
- **Tap targets:** at least 48×48 px. Focus rings are visible (a 2 px brand-teal outline with an offset) and never removed.
- **Text:** readable at 200 % browser zoom with no horizontal scroll. No text inside images, except logos.
- **Videos:** on-screen text in both languages is already burned in. Add a text transcript under each film, and an audio description note ("Music only").
- **Animations:** never flash more than 3 times per second. Every auto-moving element has a pause control (WCAG 2.2.2).
- **Forms:** labels always visible (no placeholder-only labels), errors linked to their fields, and nothing time-limited.
- **Languages:** `lang` set correctly on every page and on mixed-language spans.

---

## 16. Security

- **Headers:**
  - A strict Content-Security-Policy: `default-src 'self'`, with images from self and data:, media from self, `connect-src` to self, the API and the analytics host, and `frame-ancestors 'none'`.
  - `Referrer-Policy: strict-origin-when-cross-origin`, `X-Content-Type-Options: nosniff`, and a Permissions-Policy that allows only what's used (gyroscope only on the page that asks).
- **No third-party scripts at launch.** If Turnstile is ever enabled, it's added to the CSP only on the form pages.
- **Enquiry endpoint:** input validation, rate limits, a body size of 4 KB at most, output escaped in the console, and no echoing of input in error messages.
- **Downloads:** desktop installers are served over HTTPS with published SHA-256 checksums, and signed where the platform allows (the macOS notarisation status of the desktop app is to be confirmed).
- **Dependencies:** Dependabot and `npm audit` in CI. The lockfile is committed.
- **Subdomain takeover check:** every DNS record points to something we control.

---

## 17. Delivery plan (each phase is shippable on its own)

| Phase | Scope | Output |
|---|---|---|
| **S0** | Approve this document and decisions D1–D8. Visual mockups of Home (night + paper, desktop + phone, EN + SI), the Office page, the Member app page and the motion storyboard for X1. | Mockup artifact, signed-off copy deck for Home |
| **S1, Foundation and launch** | Project setup, tokens, header and footer, Home (H1–H11 with X1, X3, X6, X7, X8, X9), Office, Member app, Security, Get started, Demo/Contact with the enquiry endpoint and console list, Download, About, Privacy and Child safety moved with redirects, 404, TLS for esamithi.com and www, analytics, SEO basics, CI with tests and budgets. | **esamithi.com live** |
| **S2, Depth** | Feature index and the feature pages, Pricing (per D1), Help centre (about 20 articles) with search, Terms (after review), Leaflet page, short links. | |
| **S3, Hands-on** | Interactive product tour (X2), loan explainer (X4), readiness check (X5), What's new, optional paper cost helper (X10). | |
| **S4, Proof** | Stories (with consent), the live stats band (if D5), updated Play listing links, azyntra.io page trimmed to link here. | |
| **S5, Reach** | Tamil, "Ask eSamithi" assistant (D6), optional three.js device scene. | |

**Rough effort:** S0 2–3 days, S1 2–3 weeks, S2 1–2 weeks, S3 2 weeks, S4–S5 as content and decisions allow.

---

## 18. Testing and acceptance

### 18.1 Automated (CI on every pull request)

- **Build checks:**
  - the build passes
  - no broken internal links
  - every page has its language twin
  - every image has alt text in both languages
- **Playwright end-to-end:**
  - navigation in both languages
  - the language switch keeps the section
  - the enquiry form: success, validation errors, the no-JavaScript fallback, and a rate-limit message
  - device-aware Download highlighting
  - redirects from api.esamithi.com/privacy
- **Visual regression:** Home, Office and Member app pages at 360, 768, 1280 and 1920 px, in the light, dark and reduced-motion versions, in both languages.
- **axe:** zero violations on every page.
- **Lighthouse CI:** the §11.1 budgets on Home, Office, Member app and Demo. The build fails if a budget is missed.
- **Server:** unit and DB tests for `public/enquiries` (validation, rate limits, phone normalisation, storage), and for `public/stats` if built.

### 18.2 Manual before each launch phase

- A native Sinhala read-through of every page.
- The owner reads every claim against Appendix C.
- A budget Android phone on a real 4G connection: Home loads, the X1 story runs or drops to Lite smoothly, and the Play button opens the Play Store.
- An iPhone: the iPhone instructions are correct, and m.esamithi.com opens.
- WhatsApp: shared link previews look right in both languages.
- Forms: a test enquiry reaches the console and the owner's alert channel, then is deleted.

### 18.3 Launch acceptance (S1)

1. `https://esamithi.com` and `https://www.esamithi.com` serve the new site with a valid certificate. HTTP redirects to HTTPS.
2. `https://api.esamithi.com/privacy` and `/child-safety` still reach the policies.
3. The placeholder page is gone. Every other subdomain is unaffected (app, m, api, console, testbed checked by the deploy smoke test).
4. Lighthouse and axe budgets pass on production.
5. An enquiry from the live site appears in the console.
6. Analytics records a page view and a CTA click, and the browser stores no cookie.

---

## 19. Decisions (all defaults accepted on 10 Dec 2026)

| # | Question | Decision |
|---|---|---|
| D1 | Prices on the site | No numbers. "Get a price" form. |
| D2 | Launch languages | Sinhala + English; Tamil in S5 |
| D3 | Hosting | Production nginx, static files, own certificate |
| D4 | Self sign-up | No. Enquiry → operator creates the society. |
| D5 | Public live numbers | Off; fixed owner-approved figures on the home page since 18 Dec 2026 |
| D6 | AI assistant | Phase S5, answers only from approved content |
| D7 | Real testimonials and photos | Only with written consent; until then the approved village members photo only |
| D8 | Policy pages | Move to esamithi.com with permanent redirects from the API domain |
| D9 | Alert channel for new enquiries | Email to the owner plus a row in the console (WhatsApp Business API is a later option) |
| D10 | Analytics tool | Self-hosted Umami at stats.esamithi.com |
| D11 | Desktop app downloads | Hosted on esamithi.com/download with checksums. Replaces any other download location. |
| D12 | Sinhala tagline | "කඩදාසි පොත් නැති සමිතියක්", pending native review |

---

## 20. Risks

| Risk | Mitigation |
|---|---|
| "Futuristic" design scares older officers | Night/paper rhythm, plain words, big buttons, real people, user tests with two real Secretaries before launch |
| Heavy effects make the site slow on budget phones | Strict budgets in CI, three experience tiers, effects load after the content |
| A claim on the site isn't true (or stops being true) | Claims checklist (Appendix C), feature pages generated from content reviewed each release |
| Marketing traffic affects the production apps | Static files only (nginx serves them with almost no load), the enquiry endpoint is rate-limited, the CDN alternative is ready if traffic grows |
| Breaking the Play listing's privacy link | Permanent redirects with a test; the listing is updated only after the redirects are proven |
| Sinhala text renders badly | Self-hosted Noto Sans Sinhala, visual tests in Sinhala, native review |
| Spam enquiries | Honeypot, timing, rate limits; Turnstile ready to switch on |
| Two sites (azyntra.io and esamithi.com) say different things | esamithi.com is the source; azyntra.io gets a short summary that links here |
| Real society data leaking into screenshots | All media from the local demo society only; a review step in the content checklist |

---

## Appendix A — Interaction inventory and fallbacks

| # | Full | Lite | Still (reduced motion) | Keyboard | Screen reader |
|---|---|---|---|---|---|
| X1 Paper → light | Scroll-driven morph + particles | Morph, no particles | Side-by-side pairs, fade | Tab to each object, Enter flips | List of 5 before/after pairs |
| X2 Product tour | Animated hot-spots, pulse | Same, no pulse | Instant step changes | Full | Each step's instruction announced |
| X3 Live link | Receipt, light pulse, notification | Notification only | Instant update | Button | Result announced politely |
| X4 Loan explainer | Bars grow | Bars grow | Instant | Sliders with arrows | A table version of the schedule |
| X5 Readiness quiz | Slide between cards | Fade | Instant | Full | Progress "Question 2 of 6" |
| X6 Member card | 3D drag, sheen | 3D flip only | Front and back side by side | Enter flips | Both sides described |
| X7 Aurora | WebGL shader | CSS gradient | Static image | — | Hidden (decorative) |
| X8 Feature loops | Plays on hover or in view | Poster, plays on tap | Poster only | Enter plays | Caption describes the loop |
| X9 Language morph | Letter cross-fade | Fade | Instant | Full | Page language announced |

## Appendix B — Home page copy, first draft (Sinhala needs native review)

| Key | English | සිංහල (draft) |
|---|---|---|
| `home.hero.title` | Your samithi, without the paper books | කඩදාසි පොත් නැති ඔබේ සමිතිය |
| `home.hero.sub` | Members, money, loans and meetings in one place, in Sinhala and English, on the office computer and every member's phone. | සාමාජිකයින්, මුදල්, ණය සහ රැස්වීම් එකම තැනක, සිංහලෙන් සහ ඉංග්‍රීසියෙන්, කාර්යාල පරිගණකයේත් සෑම සාමාජිකයෙකුගේම දුරකථනයේත්. |
| `home.hero.cta` | Book a free demo | නොමිලේ පෙන්වීමක් ඉල්ලන්න |
| `home.hero.film` | Watch the 2-minute films | මිනිත්තු 2ක වීඩියෝ බලන්න |
| `home.hero.member` | Are you a member? Get the app → | ඔබ සාමාජිකයෙක්ද? ඇප් එක ගන්න → |
| `home.replace.title` | Five books. One calm screen. | පොත් පහක්. එක සන්සුන් තිරයක්. |
| `home.replace.receipt` | Receipt book → a printed receipt in seconds | රිසිට් පොත → තත්පර කිහිපයකින් මුද්‍රිත රිසිට්පතක් |
| `home.replace.register` | Member register → every member and family, found in seconds | සාමාජික ලේඛනය → සෑම සාමාජිකයෙක්ම සහ පවුලම, තත්පර කිහිපයකින් |
| `home.replace.loans` | Loan ledger → interest and fines worked out for you | ණය ලෙජරය → පොලිය සහ දඩ ස්වයංක්‍රීයව ගණනය වේ |
| `home.replace.cash` | Cash book → every rupee, in every wallet, always balanced | මුදල් පොත → සෑම පසුම්බියකම සෑම රුපියලක්ම, සැමවිටම සමබරව |
| `home.replace.attendance` | Attendance sheet → tap the membership card, done | පැමිණීමේ ලේඛනය → සාමාජික කාඩ්පත තට්ටු කරන්න, අවසන් |
| `home.two.title` | Two apps. One society. | ඇප් දෙකක්. එක සමිතියක්. |
| `home.safe.title` | Your society's money and records stay yours | ඔබේ සමිතියේ මුදල් සහ වාර්තා ඔබටම පමණයි |
| `home.final.title` | Let's put your samithi on eSamithi | ඔබේ සමිතිය eSamithi වෙත ගෙන එමු |

## Appendix C — Claims checklist (fill before each launch)

| Claim on the site | Page | Source (feature guide section / config) | Approved by owner |
|---|---|---|---|
| Each samithi has its own separate database | Home H6, Security | Architecture: multi-samithi | ☐ |
| Accounts lock after repeated wrong passwords | Home H6, Security | Feature guide §2.13 | ☐ |
| Receipts in English or Sinhala | Home H2, Office | §2.14 | ☐ |
| Migration Mode helps move from paper | Get started | §2.15 | ☐ |
| Attendance by membership card | Home H4 | §2.10, §3.8 | ☐ |
| Meeting agendas and minutes | Home H4, Features | §3.8 | ☐ |
| Desktop app for Windows and macOS | Office, Download | Desktop release notes | ☐ |
| iPhone web app at m.esamithi.com | Member app | Member PWA spec | ☐ |
| Backup schedule (exact wording) | Security | `deploy/prod/backup.sh` + server cron | ☐ |
| Hosting location | Security | Owner | ☐ |
| 15 samithis on eSamithi (as of December 2026) | Home, "eSamithi today" | Owner, `site/src/data/stats.ts` | ☑ 18 Dec 2026 |
| 2,000+ members on eSamithi (as of December 2026) | Home, "eSamithi today" | Owner, `site/src/data/stats.ts` | ☑ 18 Dec 2026 |
| 2 languages; 4 ways to use it (browser, desktop, Android, iPhone) | Home, "eSamithi today" | Feature guide, Download page | ☐ |

## Appendix D — Current state checked on 10 December 2026

- `esamithi.com` A record → 141.147.75.132 (the production server). Nameservers are Namecheap.
- `http://esamithi.com/` returns 200 with a one-word "eSamithi" placeholder from the catch-all nginx server (`deploy/prod/nginx/esamithi.conf`, `server_name _`).
- `https://esamithi.com/` fails: the certificate on the server doesn't include `esamithi.com`.
- `www.esamithi.com` has no DNS record.
- The Play listing's privacy URL is `https://api.esamithi.com/privacy` (`store-assets/LISTING-COPY.md`). It is served from `/srv/privacy/`, together with `/child-safety`.
- No public (unauthenticated) enquiry or sign-up endpoint exists in `server/routes/`. Societies are created through the operator's onboarding wizard.
- azyntra.io/products/esamithi already shows both films, the village members photo, the FAQ and links to app.esamithi.com and Google Play.
