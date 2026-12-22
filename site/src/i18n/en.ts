// English text for esamithi.com. si.ts must have exactly the same shape:
// `Dict` makes the Sinhala file fail to typecheck if a string is missing (§6, §12).
// Every claim here must be live in production (claims checklist, spec Appendix C).

export const en = {
  lang: 'en',
  langName: 'English',
  meta: {
    siteName: 'eSamithi',
    home: { title: 'eSamithi — welfare society software for Sri Lanka', desc: 'Members, money, loans and meetings in one place for Sri Lankan welfare societies. An office web app for officers and a phone app for every member, in Sinhala and English.' },
    office: { title: 'The office web app — eSamithi', desc: 'The society office on one screen: members, payments and receipts, loans with interest and fines, attendance, notices and annual accounts, in Sinhala or English.' },
    members: { title: 'The member app — eSamithi', desc: 'Members see their contributions, loans, dues and receipts, read notices, agendas and minutes, and carry a digital membership card. Android and iPhone.' },
    security: { title: 'Security and privacy — eSamithi', desc: 'How eSamithi keeps a society’s money and records safe: a separate database for every society, protected sign-in, roles and a record of every change.' },
    start: { title: 'Get started — eSamithi', desc: 'How a society starts on eSamithi in three steps, including moving the paper books across with Migration Mode.' },
    demo: { title: 'Book a free demo — eSamithi', desc: 'Tell us about your society and we’ll call you for a free demo in Sinhala or English, and send you a price.' },
    download: { title: 'Download — eSamithi', desc: 'Every way to get eSamithi: the member app on Google Play, the iPhone web app, the office web app and the desktop app for Windows and macOS.' },
    about: { title: 'About — eSamithi', desc: 'Why eSamithi exists, and the Sri Lankan team at Azyntra Technologies who build it.' },
    contact: { title: 'Contact — eSamithi', desc: 'Talk to the eSamithi team on WhatsApp, by phone or by email.' },
    privacy: { title: 'Privacy policy — eSamithi', desc: 'How eSamithi handles the personal data of societies and their members.' },
    child: { title: 'Child safety standards — eSamithi', desc: 'eSamithi’s standards against child sexual abuse and exploitation.' },
    thanks: { title: 'Thank you — eSamithi', desc: 'We received your enquiry.' },
    check: { title: 'Please check your details — eSamithi', desc: 'Some details in the form were missing.' },
    notFound: { title: 'Page not found — eSamithi', desc: 'This page went missing.' }
  },
  nav: {
    office: 'Office app', members: 'Member app', features: 'Features', security: 'Security', start: 'Get started', help: 'Help',
    signin: 'Sign in', signinOffice: 'Office (app.esamithi.com)', signinMembers: 'Members (m.esamithi.com)',
    demo: 'Book a demo', menu: 'Menu', close: 'Close', skip: 'Skip to content', home: 'eSamithi home', langLabel: 'Language'
  },
  footer: {
    product: 'Product', getStarted: 'Get started', help: 'Help', company: 'Company',
    office: 'Office app', members: 'Member app', desktop: 'Desktop app', download: 'Download',
    demo: 'Book a demo', start: 'How to start', security: 'Security and privacy', contact: 'Contact', whatsapp: 'WhatsApp 077 349 2658',
    about: 'About', azyntra: 'Azyntra Technologies', privacy: 'Privacy', child: 'Child safety',
    made: 'Made in Sri Lanka by Azyntra Technologies', motion: 'Motion', motionFull: 'Full', motionLite: 'Lite', motionOff: 'Off',
    play: 'Get it on Google Play'
  },
  // Shown on an English page to a browser that prefers Sinhala, so it is written in Sinhala.
  langBar: { ask: 'මෙම වෙබ් අඩවිය සිංහලෙන් බලන්නද?', yes: 'ඔව්', no: 'නැහැ, ස්තූතියි' },
  wa: { label: 'Chat with us on WhatsApp', message: 'Hello, I’d like to know about eSamithi for our society.' },
  cta: { demo: 'Book a free demo', whatsapp: 'WhatsApp 077 349 2658', openOffice: 'Open the office app', leaving: '(opens app.esamithi.com)' },
  film: {
    watch: 'Watch the film', close: 'Close the film', credit: 'Music: “Follow The Sun” by Luke Bergs & Waesto — Source: freetouse.com/music',
    musicOnly: 'Music only, with on-screen text in English and Sinhala.', transcript: 'What the film shows',
    office: { title: 'The office web app', len: '2 min 13 s', lines: ['Your whole society at a glance.', 'Every member’s record, one search away.', 'Record a payment. Print the receipt.', 'Interest and fines, worked out for you.', 'A member asks in the app. You top up the loan.', 'Mark attendance with the membership card.', 'One notice, on every member’s phone.', 'Give a member a role. Their tools appear in the app.', 'Annual accounts, ready to print.', 'Fully in Sinhala — or English.'] },
    member: { title: 'The member app', len: '1 min 56 s', lines: ['Your samithi, in your pocket.', 'Every payment, with a receipt.', 'Know exactly what you owe — anytime.', 'Need a little more? Ask from your phone.', 'Death notices and meetings — instantly.', 'Read the agenda. Suggest before the meeting.', 'Meeting minutes for every member.', 'Buy and sell within your village.', 'Treasurer? The society’s money, wherever you are.', 'Find a member. Call or WhatsApp in one tap.', 'Monthly reports and arrears, ready to share.', 'Fully in Sinhala — or English.', 'Your membership card, always with you.'] }
  },
  home: {
    eyebrow: 'For welfare societies in Sri Lanka',
    h1a: 'Your samithi,', h1b: 'without the paper books',
    sub: 'Members, money, loans and meetings in one place, in Sinhala and English, on the office computer and every member’s phone.',
    watch: 'Watch the 2-minute films', memberLink: 'Are you a member? Get the app →',
    chipTitle: 'Contribution received', chipBody: 'Receipt sent to the member',
    dashAlt: 'The eSamithi office dashboard for a demo society: members, cash, fixed deposits and loans',
    phoneAlt: 'The eSamithi member app home screen',
    // Owner-approved figures (spec decision D5): the numbers live in src/data/stats.ts
    stats: {
      title: 'eSamithi today', asOf: 'As of {month} {year}',
      months: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
      items: [
        { label: 'Samithis on eSamithi', sub: 'Each with its own separate database' },
        { label: 'Members on eSamithi', sub: 'Payments, loans and receipts in one place' },
        { label: 'Languages', sub: 'Sinhala and English, switch any time' },
        { label: 'Ways to use it', sub: 'Browser, desktop, Android and iPhone' }
      ]
    },
    replace: {
      kicker: 'What it replaces', title: 'Five books. One calm screen.', hint: 'Tap a book to see what it becomes.',
      all: 'Turn them all', back: 'Back to paper', paper: 'Paper', tap: 'Tap to turn',
      books: [
        { before: 'Member register', after: 'Every member and family, found in seconds' },
        { before: 'Receipt book', after: 'A receipt in seconds, printed or on the phone' },
        { before: 'Loan ledger', after: 'Interest and fines worked out for you' },
        { before: 'Cash book', after: 'Every rupee in every wallet, always balanced' },
        { before: 'Attendance sheet', after: 'Scan the membership card, done' }
      ]
    },
    two: {
      kicker: 'Two apps. One society.', title: 'The office records it. The member sees it.',
      sub: 'Press the button and watch a payment travel from the office to the member’s phone.',
      office: 'Office web app', officeWho: 'For the Secretary and Treasurer · browser or desktop',
      members: 'Member app', membersWho: 'For every member · Android and iPhone',
      pay: 'Record Rs 600 from Nadeesha', again: 'Record another Rs 600',
      notifTitle: 'Contribution received', notifBody: 'Rs 600.00 · Your receipt is ready',
      officeAlt: 'The member registry in the office app', phoneAlt: 'Member app home for Nadeesha'
    },
    feat: {
      kicker: 'Everything a society runs on', title: 'One place for members, money and meetings',
      bigKicker: 'Loans', bigTitle: 'Interest and fines, worked out for you',
      bigBody: 'Every loan with its guarantors, repayments on their real date, and the balance the paper book would show.',
      bigAlt: 'The loan portfolio in the office app',
      items: [
        { title: 'Member registry', line: 'Members, families, dependents and standing' },
        { title: 'Income and receipts', line: 'Printed receipts in Sinhala or English' },
        { title: 'Financial hub', line: 'Wallets, fixed deposits and assets' },
        { title: 'Reports', line: 'The annual statement and the reports a committee needs' },
        { title: 'Attendance', line: 'Meetings and funerals, by membership card' },
        { title: 'Agendas and minutes', line: 'Published to every phone, with members’ suggestions' },
        { title: 'Notices', line: 'Death notices, meetings and news, with a push' },
        { title: 'Puruka exchange', line: 'Members buy, sell and ask within their society' }
      ]
    },
    films: { kicker: 'See it working', title: 'Two short films, no talking', sub: 'Music only, with on-screen text in English and Sinhala.' },
    trust: {
      kicker: 'Your money is safe here', title: 'Built to be trusted with a society’s money', link: 'How we keep your records safe →',
      items: [
        { title: 'Every society kept apart', body: 'Each samithi has its own separate database. One society can never see another’s records.' },
        { title: 'Protected sign-in', body: 'Accounts lock after repeated wrong passwords, and each officer sees only what their role allows.' },
        { title: 'Every change has a name', body: 'Corrections and undos record who made them, when and why.' }
      ]
    },
    people: {
      kicker: 'Made for real societies', title: 'Members check their own figures, on their own phone',
      body: 'From the monthly subscription to the funeral fund, members see the same figures the office sees, in Sinhala or English.',
      caption: 'Members of a village welfare society', alt: 'Two members of a village welfare society showing the eSamithi app and their membership cards',
      stepsTitle: 'Start in three steps', stepsLink: 'How getting started works →'
    },
    steps: [
      { title: 'Your society gets its own space', body: 'We set it up, with sign-ins for your officers.' },
      { title: 'Move your paper books across', body: 'Migration Mode brings in members, opening balances and running loans.' },
      { title: 'Members install the app', body: 'From Google Play, or as a web app on iPhone.' }
    ],
    corner: {
      title: 'Already a member?', body: 'Get the app and see your contributions, loans, receipts and notices.',
      iphone: 'On iPhone? Open m.esamithi.com →', qr: 'Scan with your phone to get the app', qrAlt: 'QR code that opens the eSamithi member app page'
    },
    faqTitle: 'Questions, answered',
    faq: [
      { q: 'Do we need to buy a computer?', a: 'No. The office app runs in any modern browser, on a laptop, desktop or tablet. A desktop app for Windows and macOS is also available.' },
      { q: 'Can we move our old books across?', a: 'Yes. Migration Mode helps you bring in members, opening balances and running loans, and we help you through it.' },
      { q: 'Does every member need a smartphone?', a: 'No. The office keeps every record. Members with a phone can simply see their own figures too.' },
      { q: 'Is it in Sinhala?', a: 'Yes. Every screen, notice and printed receipt is in Sinhala and English.' },
      { q: 'What does it cost?', a: 'It depends on the size of your society. Tell us about it and we’ll send you a price.' },
      { q: 'Can one society see another society’s records?', a: 'No. Every society has its own separate database, and officers sign in to their own society only.' }
    ],
    final: { title: 'Let’s put your samithi on eSamithi', sub: 'A free demo in Sinhala or English, over a phone or video call.' }
  },
  office: {
    kicker: 'Office web app · Desktop app', h1a: 'The society office,', h1b: 'on one screen',
    sub: 'Members, payments and receipts, loans with interest and fines, attendance and notices, for the Secretary and Treasurer, in Sinhala or English.',
    dayKicker: 'A day in the office', dayTitle: 'Six jobs the paper books made slow', stepOf: 'Step {n} of {total}', prev: 'Previous step', next: 'Next step',
    steps: [
      { title: 'Find a member in seconds', body: 'Search by name, membership number or NIC. Family, dependents, bank details and standing are on one page.', alt: 'The member registry', url: '/members' },
      { title: 'Record a contribution', body: 'Pick the member, the type and the wallet. The amount goes into the right book automatically.', alt: 'The record income form', url: '/income' },
      { title: 'Print the receipt', body: 'A clean receipt in English or Sinhala, ready to print or save as PDF.', alt: 'A printed income receipt for Rs 600.00', url: '/income' },
      { title: 'Take a loan repayment', body: 'Interest and fines are worked out for you, on the real date of the payment.', alt: 'The loan portfolio', url: '/loans' },
      { title: 'Mark attendance', body: 'Meetings and funerals, by membership card or by number, in society ID order.', alt: 'The attendance register', url: '/attendance' },
      { title: 'Post a notice', body: 'Death notices, meetings and news go to every member’s phone with a push.', alt: 'The message portal', url: '/messages' }
    ],
    hlTitle: 'Built for how societies really work',
    highlights: [
      { title: 'Receipts in two languages', body: 'Every receipt and printed document in Sinhala or English, with the society’s name on top.' },
      { title: 'Migration Mode', body: 'Bring in members, opening balances and running loans from the paper books before you go live.' },
      { title: 'Annual statement', body: 'The year’s income, expenses and balances, ready for the general meeting.' },
      { title: 'Roles for every officer', body: 'Administrators, staff and view-only sign-ins, so each person sees what they need.' },
      { title: 'Meeting records', body: 'Agendas and minutes published to members’ phones, with their suggestions.' },
      { title: 'Fast for daily work', body: 'Search from anywhere, keyboard shortcuts, and undo for a payment entered by mistake.' }
    ],
    deskKicker: 'Desktop app', deskTitle: 'Prefer an app on the office computer?',
    deskBody: 'The same office app in its own window, for Windows and macOS. It opens straight to your society and prints receipts the same way.',
    deskLink: 'See all downloads →',
    finalTitle: 'See it with your own society’s books', finalSub: 'A free demo in Sinhala or English. Bring your questions about loans, receipts and moving from paper.'
  },
  members: {
    kicker: 'For every member', h1a: 'Your society,', h1b: 'in your pocket',
    sub: 'See your contributions, loans, dues and receipts. Read notices, agendas and minutes. Carry your membership card. In Sinhala or English.',
    iphoneLink: 'On iPhone? Here’s how →', screensLabel: 'App screens',
    screens: ['Home', 'සිංහල', 'My money', 'My loan', 'Notices', 'Meeting agenda', 'Suggestions', 'Membership card', 'Puruka'],
    cardKicker: 'Digital membership card', cardTitle: 'Your card is always with you',
    cardBody: 'The office scans it to mark your attendance at meetings and funerals. Tap the card to turn it over.',
    cardFront: 'Membership card, front. Tap to turn it over.', cardBack: 'Membership card, back. Tap to turn it over.',
    cardMember: 'Member', cardSince: 'Since 2019', cardScan: 'Attendance', cardShow: 'Show this at meetings and funerals', cardDemo: 'Demo card · made-up member',
    iosKicker: 'On iPhone', iosTitle: 'Add eSamithi to your Home Screen', iosOpen: 'Open m.esamithi.com',
    ios: [
      { title: 'Open m.esamithi.com in Safari', body: 'Type the address, or scan the QR code your society gives you.' },
      { title: 'Tap the Share button', body: 'The square with an arrow, at the bottom of the screen.' },
      { title: 'Choose “Add to Home Screen”', body: 'eSamithi now opens from its own icon, like any app.' }
    ],
    safeKicker: 'Safe for members', safeTitle: 'Only you see your money',
    safe: ['Your contributions and loans are visible only to you and your society’s office.', 'Notices come only from your own society.', 'Nothing is sold, and nothing is shared with advertisers.'],
    help: [
      { q: 'How do I sign in the first time?', a: 'Enter your NIC number and date of birth as your society has them, then choose your own PIN.' },
      { q: 'I forgot my PIN', a: 'Tap “Forgot PIN?” on the sign-in screen, confirm your NIC and date of birth again, and choose a new PIN.' },
      { q: 'I changed my phone', a: 'Install the app on the new phone and sign in with your NIC and PIN. eSamithi staff never ask for your PIN.' }
    ]
  },
  security: {
    kicker: 'Security and privacy', h1: 'Your society’s money and records stay yours',
    sub: 'Written for a Treasurer, not an engineer. Open “More detail” under any point for the technical version.',
    more: 'More detail',
    points: [
      { title: 'A separate space for every society', body: 'Each samithi has its own database. Officers sign in to their own society, and one society can never see another’s records.', detail: 'Every request is checked against the society it belongs to. Databases are separated per society, not just filtered by a column.' },
      { title: 'Protected sign-in', body: 'After repeated wrong passwords an account is locked for a while, and sessions end safely when they expire.', detail: 'Passwords are never stored as plain text. Sign-in attempts are rate-limited, and short-lived access tokens are renewed with rotating refresh tokens.' },
      { title: 'Roles that limit what each person can do', body: 'Administrators, staff and view-only sign-ins. A view-only user can look, but cannot change anything.', detail: 'Roles are enforced on the server for every change, not only hidden in the screens.' },
      { title: 'Every change has a name', body: 'Loan corrections and undone payments keep the officer’s name, the time and the reason.', detail: 'Corrections need a written reason. Payments that form the starting figures from the paper books cannot be undone.' },
      { title: 'Encrypted on the way', body: 'The office web app, the member app and this website talk to our servers over encrypted connections.', detail: 'HTTPS (TLS) on app.esamithi.com, m.esamithi.com, api.esamithi.com and esamithi.com.' },
      { title: 'What members can and can’t see', body: 'A member sees their own contributions, loans and receipts, and their own society’s notices, agendas and minutes. Never another member’s money.', detail: 'Member sign-in uses the NIC and a PIN the member chooses. Too many wrong PINs lock the account for a while.' }
    ],
    pdpaTitle: 'Your rights under Sri Lankan law',
    pdpaBody: 'Sri Lanka’s Personal Data Protection Act, No. 9 of 2022, gives members and societies rights over their data. To ask for a copy of your data, or for it to be deleted, contact your society’s office or write to us. The privacy policy explains the details.',
    privacyLink: 'Read the privacy policy →'
  },
  start: {
    kicker: 'Get started', h1: 'From paper books to eSamithi, step by step',
    sub: 'Most of the work is ours. You bring your member list and your books, and we help you through each step.',
    steps: [
      { title: 'A short call or demo', body: 'We show eSamithi in Sinhala or English and answer your questions about loans, receipts and members.' },
      { title: 'Your society’s own space', body: 'We create your society’s separate space and the sign-ins for your officers.' },
      { title: 'Move your records across', body: 'Migration Mode lets you enter members, opening balances and running loans before you go live.' },
      { title: 'Invite members', body: 'Members install the app from Google Play, or use the web app on iPhone, and sign in with their NIC.' }
    ],
    prepTitle: 'What to prepare',
    prep: ['The member list: names, membership numbers and NIC numbers', 'Family details you keep in the register', 'Each wallet’s balance on the day you start: cash in hand and bank accounts', 'Running loans: amount, date issued, what has been repaid and the guarantors', 'Fixed deposits and other assets, if any'],
    migTitle: 'How Migration Mode protects your figures',
    migBody: 'While Migration Mode is on, you enter the society as it stands on paper. The figures you bring across become the starting figures, and payments inside them are protected: they can’t be undone by mistake later. When everything matches the books, you switch to live work.',
    finalTitle: 'Ready when you are', finalSub: 'Book a free demo and we’ll plan your start together.'
  },
  demo: {
    kicker: 'Free demo · Get a price', h1a: 'Let’s talk about', h1b: 'your samithi',
    sub: 'Tell us a little about your society. We’ll call you, show eSamithi with examples like your own books, and send you a price.',
    next: [
      { title: 'We call you', body: 'Within one working day, in Sinhala or English.' },
      { title: 'A free demo', body: 'On a phone or video call, with examples like your own books.' },
      { title: 'Your price and a start date', body: 'We set up your society and help move your records across.' }
    ],
    waNow: 'Rather chat now? WhatsApp 077 349 2658',
    formTitle: 'Book a free demo', formNote: 'Fields marked * are needed. Nothing is sent until you press the button.',
    name: 'Your name *', role: 'Your role *', choose: 'Choose…',
    roles: { secretary: 'Secretary', treasurer: 'Treasurer', president: 'President', committee: 'Committee member', adviser: 'Adviser (several societies)', other: 'Other' },
    members: 'Members, roughly', bands: { lt100: 'Under 100', '100-300': '100–300', '300-1000': '300–1,000', gt1000: 'Over 1,000' },
    society: 'Society name *', societyHint: 'e.g. Sarana Welfare Society', district: 'District', phone: 'Phone *', phoneHint: '07X XXX XXXX',
    whatsapp: 'This number is also on WhatsApp', email: 'Email (optional)', callLang: 'Language for the call',
    message: 'Anything we should know?', optional: '(optional)', messageHint: 'e.g. We have 220 members and 30 running loans in paper books.',
    submit: 'Request my demo', sending: 'Sending…', privacy: 'We use these details only to contact you. See our',
    privacyLink: 'privacy policy',
    err: { name: 'Please tell us your name.', role: 'Please choose your role.', society: 'Please add your society’s name.', phone: 'Please enter a Sri Lankan number, like 077 123 4567.', email: 'Please check the email address, or leave it empty.', busy: 'Too many requests from this connection. Please try again in an hour, or WhatsApp us.', network: 'We couldn’t send it. Please check your connection and try again. Nothing you typed is lost.', summary: 'Please check the highlighted fields.' },
    thanksTitle: 'Thank you, {name}', thanksAnon: 'Thank you', thanksBody: 'We’ll call you within one working day. If you don’t want to wait, send us a message on WhatsApp.',
    another: 'Send another enquiry', home: 'Back to the home page',
    checkTitle: 'Please check your details', checkBody: 'Some required details were missing or not quite right: your name, your role, your society’s name and a Sri Lankan phone number are needed.', checkBack: 'Back to the form'
  },
  download: {
    kicker: 'Download', h1: 'Every way to get eSamithi', sub: 'We’ve highlighted the one that suits this device.',
    suggested: 'Suggested for this device',
    android: { title: 'Member app for Android', body: 'From Google Play. For every member.', cta: 'Get it on Google Play' },
    iphone: { title: 'Member app on iPhone', body: 'Open m.esamithi.com in Safari, then Share → Add to Home Screen.', cta: 'Open m.esamithi.com' },
    web: { title: 'Office web app', body: 'In any modern browser. For officers of the society.', cta: 'Open app.esamithi.com' },
    windows: { title: 'Desktop app for Windows', cta: 'Download for Windows' },
    mac: { title: 'Desktop app for macOS', cta: 'Download for macOS', note: 'For Macs with Apple silicon (M1 or newer).' },
    version: 'Version {v}', released: 'released {d}', size: '{s} MB', checksum: 'SHA-512 checksum', unavailable: 'Not available right now. Please contact us.'
  },
  about: {
    kicker: 'About', h1: 'Why eSamithi exists',
    paras: [
      'Almost every Sri Lankan village has a welfare society. Members pay a small amount each month, and when a family loses someone, the society is there with money, food and hands to help. Many societies also run loans and a funeral fund, and keep careful books.',
      'Those books are kept by volunteers: the Secretary and the Treasurer, often after a long working day. Receipt books run out, ledgers get wet, and at the annual meeting someone has to add everything up by hand.',
      'eSamithi keeps the society’s way of working and takes the paper work off the volunteers. The office records a payment once, the receipt prints itself, the loan works out its own interest and fines, and every member can see their own figures on their phone.'
    ],
    teamTitle: 'Built by Azyntra Technologies',
    teamBody: 'eSamithi is designed and built in Sri Lanka by Azyntra Technologies, a software company that makes products for Sri Lankan businesses, schools and communities.',
    azyntra: 'Visit azyntra.io →'
  },
  contact: {
    kicker: 'Contact', h1: 'Talk to the eSamithi team', sub: 'In Sinhala or English. WhatsApp is usually the fastest.',
    waTitle: 'WhatsApp', waBody: 'Message us any time. We reply during working hours.', phoneTitle: 'Phone', phoneBody: 'Monday to Friday, 9 am to 5 pm.',
    formTitle: 'Prefer a call back?', formBody: 'Use the demo form and we’ll call you within one working day.',
    membersNote: 'Are you a member with a question about your own money or PIN? Please contact your society’s office first: they keep your records.'
  },
  legal: { english: 'This policy is published in English. A Sinhala version is being prepared; if anything is unclear, contact us and we will explain it in Sinhala.', updated: 'Last updated' },
  notFound: { h1: 'This page went missing', body: 'Like a receipt in an old book. Try one of these instead:' }
}

type Widen<T> = T extends string ? string : T extends readonly (infer U)[] ? Widen<U>[] : { [K in keyof T]: Widen<T[K]> }
export type Dict = Widen<typeof en>
