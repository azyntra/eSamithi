# eSamithi — Member App for iPhone (installable PWA) Requirements and Plan

**Status:** W1 live 1 Dec 2026 · W2 live 2 Dec 2026 · W3 built 2 Dec 2026, on the testbed first · **Date:** 29 November 2026, updated 2 December 2026
**Owner:** Sachira · **Applies to:**
- `mobile/` (the same Expo Router code base, exported for the web)
- `server/` (member sign-in by cookie, web push, one audio format)
- `deploy/prod/` (the `m.esamithi.com` site)

**Builds on:**
- `MEMBER-MOBILE-APP-REQUIREMENTS.md` (the member app)
- `MOBILE-APP-REDESIGN-REQUIREMENTS.md` (eSamithi Calm)
- `MEETING-MINUTES-REQUIREMENTS.md` and `MEETING-AGENDAS-REQUIREMENTS.md` (Meeting Records)

---

## 0. Summary

Members with an iPhone get the eSamithi member app as a website they add to their Home Screen. It opens with the eSamithi icon, in its own window, and looks and works like the Android app:
- the same sign-in (society code, NIC + birthday, PIN);
- the same records and screens;
- English and Sinhala;
- light and dark mode;
- notifications on iOS 16.4 and later;
- in a later phase, the Secretary's photo, PDF, recording and publishing work.

**It is not a second app.** The Android app is built with Expo Router on React Native, and the project already has `react-native-web`, `react-dom` and `"web": {"output": "static"}` in `mobile/app.json`. The same screens have run in a browser before: the 25 Nov 2026 blank-screen investigation reproduced the minutes flow on the web.

The plan exports the existing app for the web. Where a feature uses something only a phone has, a small web version of that one module stands in for it (§2.3). Screens, business rules, translations and API calls are shared, so a fix or a new feature reaches Android and iPhone together.

### 0.1 Owner decisions (29 Nov 2026)

| # | Question | Decision |
|---|---|---|
| P1 | Address | **`https://m.esamithi.com`**: a member-only site, separate from the office app at `app.esamithi.com` (its own cookies and storage). |
| P2 | Staying signed in | **A secure HttpOnly cookie** set by the server. Page scripts can't read it, and it is not cleared by Safari's 7-day storage clean-up (§3). |
| P3 | Delivery | **Three phases**, each shipped on its own: **W1** install, sign-in and every member feature; **W2** notifications; **W3** the Secretary's workflows on iPhone (§11). |
| P4 | This step | This document and its PDF came first; building started on 1 Dec 2026. |

---

## 1. Goals, users, non-goals

### 1.1 Goals

1. **An iPhone member can do what an Android member can:** see their contributions, loans and receipts, read notices and meeting records, use Puruka, show their membership card, and send requests.
2. **One account, one set of records** across Android and iPhone. The PWA uses the same member account and data as the Android app.
3. **No App Store dependency.** No Apple developer account, no review, no yearly fee. Updates reach iPhones the moment they are deployed.
4. **The Secretary can work from an iPhone** (phase W3).

### 1.2 Users

| User | Notes |
|---|---|
| iPhone members | Fewer than Android members, often family members abroad or younger members. Safari users, mostly iOS 16–18. |
| A Secretary with an iPhone | Must be able to photograph pages, record and publish (W3). Until then they use the office web app (minutes OD1). |
| Android members | Keep the Play app. The PWA also works in Chrome on Android, but it is not promoted there. |

### 1.3 Non-goals (v1)

* **An App Store app.** This is a website installed to the Home Screen.
* **Face ID / Touch ID unlock.** The PIN is the sign-in on iPhone. Biometrics through WebAuthn can come later (OD-W3).
* **Attendance marking by nominated members on iPhone.** It scans QR codes with the camera, and Safari has no built-in QR reader (`BarcodeDetector`). The screen tells an iPhone user to use the Android app or the office (OD-W4).
* **Working offline beyond reading what is cached.** As on Android, changes need a connection.
* **Societies hosted on another eSamithi server** than the one `m.esamithi.com` serves. Today every real society is on the production server (§3.6).

---

## 2. Architecture

### 2.1 One code base, two outputs

```
mobile/src  ──expo export --platform android──►  Play app (Hermes bundle, OTA updates)
            └─expo export --platform web──────►  m.esamithi.com (static files + service worker)
```

* **Code organisation:** platform differences live in **`*.web.ts(x)` files next to the native module** they replace. Metro picks them up automatically, so screens import one name. The rule: a screen never contains `Platform.OS === 'web'`; an adapter does.
* **Build:** the web build is `npx expo export --platform web`, which produces static HTML per route plus JS/CSS. After the export a build step adds:
  - the PWA manifest;
  - Apple meta tags and icons;
  - a Workbox service worker (§2.4).
* **Native app untouched:** none of this changes the native app. A `*.web.ts` file is never included in the Android bundle, and the fingerprint check before each OTA stays the gate (`fingerprint:compare`).

### 2.2 Hosting (`m.esamithi.com`)

* **DNS:** the owner adds one **A record** for `m.esamithi.com` pointing at the production server (141.147.75.132). HTTPS comes from certbot, as for `app.esamithi.com`.
* **nginx:** a server block modelled on `deploy/prod/nginx/app.conf.disabled`:
  - `/api/` is proxied to the production API, so the API is **same-origin** with the app. That is what lets the cookie work on iPhone (Safari blocks cross-site cookies).
  - `/directory/` is proxied to the society directory, as the office app does.
  - Static files: `/_expo/static/*` is immutable with a one-year cache. `index.html`, `sw.js` and `manifest.webmanifest` are `no-cache`.
  - Security headers come from `app-headers.inc`, with a member-site CSP: `default-src 'self'`; `img-src 'self' blob: data:`; `media-src 'self' blob:`; `connect-src 'self'`.
* **Deploy:** `deploy/prod/deploy-member-web.sh`. It is a copy of `deploy-web.sh`: release folders plus a symlink flip, an asset pool so open tabs keep working, a smoke test and rollback.
* **Testbed:** `https://console.esamithi.com/iphone/`. It is built with Expo's `experiments.baseUrl = "/iphone"`, and its API is the testbed's. (Not `/m`: expo-router strips the base from the start of every path, so `/meeting-records`, `/me` and `/money` broke. No screen's address may start with the testbed base.) The path is **excluded from basic auth**: a Home Screen app can't answer a basic-auth prompt, and members still need their PIN anyway.

### 2.3 What needs a web version

The list below comes from the imports in `mobile/src`. "As is" means the library's own web version is enough.

| Module | Used by | Web plan |
|---|---|---|
| `expo-secure-store` (no web implementation: `ExpoSecureStore.web.js` is empty) | `api/client.ts`, `auth/AuthContext.tsx`, `lib/profiles.ts`, `lib/noticesSeen.tsx`, `i18n`, `theme.tsx`, `lib/rememberedNic.ts`, `lib/appUpdate.tsx`, meeting records screens | **`lib/storage.ts`**: one get/set/delete API. Native uses SecureStore. Web uses `localStorage` for **non-secret** values only (profiles, active society, language, theme, notices-seen, remembered tab, typed suggestion). **The refresh token is never stored on the web**: it lives in the cookie (§3). |
| `expo-local-authentication` | `(tabs)/me.tsx`, `AuthContext` | The web version reports "not available", so the biometric switch is hidden and no biometric gate runs. |
| `expo-notifications`, `expo-device` | `lib/push.ts`, `(tabs)/_layout.tsx` | `lib/push.web.ts`: Web Push (§5). The tap routing from `(tabs)/_layout.tsx` moves into one shared function `openFromPush(data)`, used by both. |
| `expo-file-system` (no web implementation) | `api/minutes.ts` (`uploadRecording`), `ui/MinutesRecorder.tsx` | Web: the recording is a `Blob`, sent in 5 MB chunks with `Blob.slice`, and kept in IndexedDB for recovery (W3, §6). |
| `expo-image-picker` | `puruka-new.tsx`, minutes/agenda draft | Works as is: a file input. Camera capture uses `capture="environment"`. |
| `expo-image-manipulator` | the same two screens | Works as is (canvas); the 2000 px resize and JPEG 0.8 are kept. |
| Photo uploads (`FormData` with `{uri,name,type}`) | `api/minutes.ts addPage`, Puruka | Web: `fetch(uri).blob()`, then append the Blob. One helper, `appendPhoto(form, uri)`, used by both. |
| `react-native-view-shot` + `expo-sharing` | `app/card.tsx` | The card is captured to PNG (view-shot has a web version). Sharing uses `navigator.share({ files })` (iOS 15+), and falls back to downloading the PNG. |
| `expo-brightness` (card brightness) | card screen | Not available on the web; it is skipped. |
| `expo-audio` | `MinutesPlayer`, `MinutesRecorder` | Playback works as is (HTML audio; iPhone plays m4a). Recording uses the library's web recorder (MediaRecorder; iPhone produces `audio/mp4`) in W3. |
| `expo-keep-awake` | recorder, attendance | Web: the Screen Wake Lock API (iOS 16.4+), so the phone doesn't lock mid-recording. |
| `expo-camera` | `attendance/[id].tsx` | Not on the iPhone in v1 (§1.3). |
| `expo-haptics` | toast, pressable | No-op on the web. |
| `expo-web-browser` | open PDF | Web: open in a new tab (Safari shows PDFs natively). |
| `expo-updates` | `lib/errorReporter.ts` | Web: report the deployed build id instead of the update id. |
| `lib/appUpdate.tsx` (Play Store prompt) | root layout | **Must not run on the web** (iPhones have no Play Store). It is replaced by the service-worker update prompt (§7.2). |
| Gestures (`react-native-gesture-handler`, `PhotoViewer` pinch zoom) | page viewer, card | Check on iPhone. If pinch zoom misbehaves under Safari, the web `PhotoViewer` uses the browser's own zoom on an `<img>`. |

### 2.4 Service worker and manifest

* **Manifest:**
  - `name` and `short_name` are `eSamithi`;
  - `display: standalone`, `start_url: /`, `scope: /`;
  - theme colour `#1E64D4`;
  - icons at 192/512, maskable, from the Android icon.
* **iOS tags:**
  - `apple-touch-icon` at 180 px;
  - `apple-mobile-web-app-capable`;
  - `apple-mobile-web-app-status-bar-style` `default`, and `black-translucent` in dark mode;
  - `viewport-fit=cover`, so content respects the notch and home bar through `env(safe-area-inset-*)`.
* **Workbox** (generated after export):
  - precache the app shell, fonts and icons;
  - **never cache API responses or signed file links**, which are private;
  - an offline fallback page;
  - **prompt-mode updates** (§7.2);
  - in W2, the `push` and `notificationclick` handlers.

---

## 3. Sign-in, sessions and societies

### 3.1 Flows

The same screens as Android, from `mobile/src/app/(auth)`:
1. society code;
2. NIC and date of birth;
3. set a PIN;
4. PIN login;
5. "Forgot PIN" via the office.

The server rules apply unchanged (`server/routes/memberAuth.routes.js`):
- lockout after wrong PINs (`423`);
- disabled app access;
- inactive members;
- a PIN reset by the office ends every session.

### 3.2 Cookie mode (server)

* **WEB-AUTH-1:** A request carrying **`X-Client: web`** to `login`, `set-pin` or `refresh` gets its refresh token **as a cookie instead of in the response body**. The cookie:
  - **name:** `esm_m_<slug>`, one per society;
  - **flags:** `HttpOnly; Secure; SameSite=Strict`;
  - **path:** `Path=/api/v1/member-auth`, so it is sent only to sign-in endpoints;
  - **lifetime:** `Max-Age` = 365 days, matching the sessions made on 29 Nov 2026.

  The access token is still returned in the body and kept in memory only.
* **WEB-AUTH-2:** `POST /member-auth/refresh` with `X-Client: web` and an empty body reads the cookie of the society named in `X-Samithi`. The token is kept and its expiry extended, as for the app (no rotation, `83dafa54`), and the cookie's `Max-Age` is renewed.
* **WEB-AUTH-3:** `logout` revokes the token and clears that society's cookie.
* **WEB-AUTH-4, CSRF:** cookie-mode requests must carry `X-Samithi` and must not come from another site: the browser's `Sec-Fetch-Site: cross-site` gets `403`. The `X-Client` header itself forces a CORS check, and `SameSite=Strict` already stops other sites from sending the cookie.
* **WEB-AUTH-5:** the Android app is unaffected: no `X-Client` header means the refresh token stays in the body, as today.

### 3.3 Client

* `api/client.ts` web variant:
  - `refreshSession()` posts with `withCredentials` and `X-Client: web`, and no token;
  - a rejection (`401`/`400`/`423`) signs out as today;
  - a network failure keeps the member signed in (same rule as `AuthContext` since 29 Nov).
* **Profiles** (the list of societies on this phone) and the active society live in `localStorage` through `lib/storage.ts`. If Safari ever clears them, the cookie survives: re-entering the society code signs the member straight in, with no PIN.
* **Adding and switching societies** works as on Android (`switchProfile`). Each society has its own cookie, so switching never needs a PIN while that society's session is alive.

### 3.4 Remembered society, sign-out, isolation

* **WEB-AUTH-6, sign-out:**
  - revokes the session and clears the cookie;
  - clears the React Query cache;
  - deletes that society's local drafts **after warning** if any are unsent (W3);
  - removes the notification subscription for that society (W2).
* **WEB-AUTH-7, isolation:** every stored key already includes the society slug (`esamithi.mr.tab.<slug>`, `esamithi.mm.queue.<slug>.<id>`, and so on). The query cache is cleared on every switch (`switchProfile`). This document requires the same on the web, and the W1 tests check it.

### 3.5 Biometrics

Hidden on the web (§2.3). The PIN screen is the unlock (OD-W3).

### 3.6 Which societies the site serves

The site talks only to its own server (same-origin `/api/v1`). When a society code resolves, through `/directory/`, to a different server's `api_url`, the PWA says "This society uses another eSamithi server. Use the Android app or ask your society office." Today all real societies are on production. A second server would get its own member host or an nginx route per society (later).

---

## 4. Member features (W1)

Every screen is the Android screen, rendered by `react-native-web`. Required checks per area:

| Area | Works as is | Web-specific work |
|---|---|---|
| Home | status, dues, balances, activity, Next meeting card, shortcuts | — |
| Money: Contributions, Loans | history, receipts (`receipt/[kind]/[id]`), loan detail, guarantors | — |
| Puruka | browse, detail, my posts, sold / renew | photo picker and upload Blob (§2.3); `tel:` and WhatsApp links |
| Notices | list, detail, death and meeting notices, agenda notices | — |
| Me | profile, requests, benefits, guarantees, society funds, settings, help, report a concern, add or switch society | the card's share (§2.3); biometric switch hidden; push switch (W2) |
| Meeting Records | Minutes and Agendas tabs, reader, PDF (new tab), suggestions, comments, versions | audio playback check on iPhone |
| Attendance (nominated members) | — | on iPhone: "Marking attendance needs the Android app" (OD-W4) |

**WEB-UI rules**
* **Keyboard:** on iPhone the on-screen keyboard must not cover the input being typed into (PIN, suggestion composer, Puruka form). The web `KeyboardAvoidingView` uses `window.visualViewport`; the suggestion bar sticks to the keyboard top.
* **Safe areas:** the tab bar and bottom bars respect the home-indicator inset; headers respect the notch.
* **Fonts:** Inter and Noto Sans Sinhala ship as woff2 with the site, so Sinhala renders the same as Android. Check the long Sinhala labels on a 375 pt-wide iPhone SE.
* **Links:** deep links `/meeting-records/12`, `/notice/5` and so on work as real URLs. A tapped notification or a shared link opens the right screen after sign-in.

---

## 5. Notifications (W2)

### 5.1 Server

* **WEB-PUSH-1:** table `member_web_push_subscriptions`:
  - columns: `id`, `member_id`, `endpoint` (`UNIQUE`), `p256dh`, `auth`, `user_agent`, `created_at`, `last_success_at`;
  - foreign key to members, `ON DELETE CASCADE`.
* **WEB-PUSH-2:** endpoints:
  - `POST /me/web-push` `{subscription}` to subscribe (idempotent on `endpoint`);
  - `DELETE /me/web-push` `{endpoint}` to unsubscribe;
  - `GET /me/web-push/key` returns the public VAPID key (`503 WEB_PUSH_OFF` until the server has VAPID keys).
* **WEB-PUSH-3:** `lib/push.js` sends every message to **both** Expo tokens and web subscriptions, using the `web-push` package and VAPID keys from `.env`. A `404` or `410` from the push service deletes the subscription, as `DeviceNotRegistered` does for Expo today. The payload is `{title, body, data}` (under 4 KB) with the same `data` as Android (`type`, `id`/`report_id`, `sam`).
* **WEB-PUSH-4:** every existing sender works with no change at its call site: notices, minutes, agendas, reminders, Puruka expiry and comment replies.

### 5.2 Client

* **WEB-PUSH-5:** on an iPhone, notifications are only possible in the **Home Screen app** (iOS 16.4+).
  - **In Safari:** Me shows "To get notifications, add eSamithi to your Home Screen" with the §7.1 steps.
  - **In the Home Screen app:** a card on Home and a switch in Me read **Enable notifications**.
* **WEB-PUSH-6:** permission is asked **only after the member taps Enable**. A refusal leaves the Notices tab exactly as it is and explains how to allow later: Settings → Notifications → eSamithi.
* **WEB-PUSH-7, opening a notification:** the service worker focuses the open window, or opens one, at the screen from the existing push mapping in `(tabs)/_layout.tsx` (announcement → notice; minutes or agenda → record or comments). It passes `?sam=`, so the app switches society first if needed.
* **WEB-PUSH-8:** a subscription belongs to the society that registered it. Each society has its own switch: members turn notifications on for each society they want. Sign-out removes that society's subscription.

---

## 6. The Secretary on iPhone (W3)

The same screens as Android (`meeting-records/secretary`, `draft/[id]`), with:

* **WEB-SEC-1, photos:** the file input with `capture="environment"` takes one page at a time ("next page?" loop as on Android), or several from the photo library. Pages are resized on the phone, then uploaded **one at a time from a queue kept in IndexedDB** (Blobs, not file URIs). A failed upload keeps its place with Retry. A closed tab resumes the queue next time.
* **WEB-SEC-2, PDF:** "Preview PDF" opens the signed link in a new tab.
* **WEB-SEC-3, recording:**
  - Format: MediaRecorder `audio/mp4`. The server already accepts it, since `ftyp` is sniffed as m4a in `server/lib/minutesMedia.js`.
  - Screen lock: the Wake Lock API keeps the screen on while recording.
  - Crash safety: every 10 seconds the recorded data so far is saved to IndexedDB, so a crash or reload keeps what was recorded.
* **WEB-SEC-4, interrupted recording:** iOS stops a web recording on a call, a screen lock or a switch to another app. The recorder then:
  - keeps the audio up to that moment;
  - says "Recording stopped at 12:04 — the part so far is kept";
  - offers **Play**, **Upload this recording** and **Record again**.

  Continuing into the same file is not possible on the web (§13, OD-W5).
* **WEB-SEC-5, chunked upload:** the recording uploads in 5 MB parts with resume, from IndexedDB. It is removed from the phone only after `complete` succeeds.
* **WEB-SEC-6, other browsers:** if a browser produces WebM (Chrome on Android or desktop), the server also accepts `audio/webm` (EBML signature `1A 45 DF A3`). On the iPhone the recorder always asks for `audio/mp4`, so iPhones can play it.
* **WEB-SEC-7, permissions:** when the camera or microphone is denied, the screen shows Settings → Safari → Camera / Microphone → Allow (or Settings → eSamithi in the Home Screen app), with a "Try again" button.
* Publishing, agendas, suggestions, replies, Added and Noted are unchanged.

---

* **WEB-SEC-8, jumping to a time:** browsers record a "fragmented" MP4, in which Android's player cannot jump to a time. When an upload completes, the server rewrites it with one index at the front (`server/lib/mp4.js`). The sound is copied unchanged; a file that cannot be rewritten is kept as it arrived.

## 7. Installation, updates and reliability

### 7.1 Installing

* **WEB-INST-1, iPhone in Safari:** a first-visit sheet and a permanent "Install on iPhone" item in Me / Help show three illustrated steps, in English and Sinhala:
  1. Tap **Share** (□↑).
  2. Choose **Add to Home Screen**.
  3. Tap **Add**.

  Once installed (`display-mode: standalone`), the sheet never shows again.
* **WEB-INST-2:** Android Chrome is not prompted. A one-line link points to the Play Store app.
* **WEB-INST-3, how members find it:** the office posts a notice with the link, and a QR poster for the meeting hall is generated from the office web (Reports → App usage → **iPhone poster**; `m.esamithi.com` with the society code pre-filled: `/?code=SAM-4217`). Pre-filling skips the society-code step.

### 7.2 Updates

* **WEB-UPD-1:** a new deploy installs a new service worker in the background. The app shows "A new version is ready — Reload". The reload logic is the one fixed in the office app on 29 Nov: it messages the waiting worker, reloads when it takes over, and reloads anyway after a timeout.
* **WEB-UPD-2:** **the prompt waits** while a recording is in progress, a page upload queue is busy, or a form has unsent text. It shows after these finish. Drafts in IndexedDB and `localStorage` survive the update.
* **WEB-UPD-3:** the Play Store update prompt (`lib/appUpdate.tsx`) is disabled on the web (§2.3).

### 7.3 States

Loading skeletons, ErrorView with Retry, and the StaleBanner work unchanged. The service worker's offline page appears only when the app shell itself can't load.

---

## 8. Server changes (summary)

| Phase | Change | Where |
|---|---|---|
| W1 | Cookie mode for member sign-in, origin check | `routes/memberAuth.routes.js`, a small `lib/memberCookie.js` |
| W1 | Sessions' `app_version` and platform for the web: `X-App-Platform: web`, so the office's App usage report shows iPhone (web) members | `middleware/memberAuth.js` (already stores platform) |
| W2 | `member_web_push_subscriptions` (migration 025), subscribe/unsubscribe/key endpoints, `web-push` sender inside `lib/push.js` | `migrations/index.js`, `routes/me.routes.js`, `lib/push.js` |
| W3 | Accept `audio/webm`; make browser recordings seekable; the App usage report counts iPhone notifications | `lib/minutesMedia.js sniffAudio`, `lib/mp4.js`, `routes/reports.routes.js` |

There is no change to the business rules, permissions or data. iPhone members use the same tables, endpoints and checks as Android.

---

## 9. Security and privacy

* **Tokens:** the refresh token is HttpOnly. The access token is in memory only. Nothing secret is in `localStorage` (WEB-AUTH-1, §2.3).
* **Caching:** API responses and signed file links are never cached by the service worker (§2.4).
* **Isolation:** the member site has its own origin, so it shares no cookie or storage with the office app.
* **Privacy page:** add "the website version for iPhone" to the privacy page. It stores a sign-in cookie and, if allowed, a notification subscription. There is no tracking.
* **Play Data safety:** unchanged. The PWA is not distributed through Play.

---

## 10. Testing

### 10.1 Automated

* Unit tests for the adapters: storage, cookie refresh, push routing and Blob upload.
* Server DB tests:
  - cookie mode: login sets the cookie; refresh by cookie; logout clears it; origin check; Android mode unchanged;
  - web-push subscriptions and removal on `410` (W2);
  - webm sniffing (W3).
* **Playwright against the testbed with WebKit, iPhone 13 and iPhone SE profiles:**
  - code → NIC/birthday → PIN → Home;
  - Money, a receipt, Notices;
  - a Puruka post with a photo;
  - an agenda's suggestion;
  - switch society;
  - sign out (cookie gone, cache empty);
  - accessibility scan (axe) in English and Sinhala.

### 10.2 Real iPhones (owner)

Run on an iOS 16.x phone and an iOS 17/18 phone, both in Safari and in the Home Screen app:
* install and the icon;
* sign in, close and reopen next day (still signed in);
* every tab;
* the keyboard on PIN and suggestion fields;
* dark mode;
* Sinhala;
* (W2) enable notifications, receive a notice, tap it into the right screen, refuse and confirm Notices still work;
* (W3) take 5 pages, reorder, preview the PDF, record 30 minutes with the screen left alone, lock the screen mid-recording and recover, turn on airplane mode mid-upload and resume, publish.

---

## 11. Release plan

| Phase | Scope | Ships by |
|---|---|---|
| **W0** | This document approved; DNS A record for `m.esamithi.com` added by the owner | — |
| **W1** | Web adapters (§2.3); cookie mode (§3); `m.esamithi.com` and testbed `/iphone/`; manifest, icons, service worker, install sheet; update prompt; feature checks (§4); attendance message; tests §10.1; privacy page | API deploy, then `deploy-member-web.sh` |
| **W2** | Web push end to end (§5) | API deploy (migration 025, VAPID keys) and site deploy |
| **W3** | Secretary on iPhone (§6): IndexedDB queues, recording with wake lock and recovery, webm accepted | API and site deploy |

Each phase is tested on the testbed (`console.esamithi.com/iphone/`) with DEM-9361 / TES-5155 before production. None of it needs an Android OTA unless a shared screen changes; any that do go through the usual two-runtime OTA.

---

## 12. Acceptance criteria → requirements

| # | Brief acceptance criterion | Covered by |
|---|---|---|
| 1 | Open the website, add to the Home Screen, launch with the eSamithi icon | §2.2, §2.4, WEB-INST-1 |
| 2 | Existing members sign in and see the same records as on Android | §3, §4 |
| 3 | All listed member features work through normal navigation | §4 |
| 4 | English and Sinhala display correctly on supported iPhones | §4 (fonts), §10.2 |
| 5 | Eligible members enable notifications and open the content from one | §5 |
| 6 | The Secretary completes photo, PDF, recording and publishing from an iPhone | §6 |
| 7 | Permission changes take effect in the PWA | WEB-AUTH-2 (every refresh re-checks access), §2 of the minutes spec (the Secretary is re-read on every request) |
| 8 | Failed uploads and interrupted recordings offer clear recovery | WEB-SEC-1, -4, -5 |
| 9 | Updating preserves drafts and does not interrupt recording or submission | WEB-UPD-1, -2 |
| 10 | Testing on real iPhones in Safari and Home Screen mode, covering login, notifications, camera, long recordings, screen lock and connection loss | §10.2 |

Brief → section traceability:
* Access and installation → §2.2, §7.1
* Existing member accounts → §3
* Member features → §4
* Secretary's phone workflow → §6
* Notifications → §5
* Appearance, updates and reliability → §2.4, §4, §7
* Acceptance criteria → this table

---

## 13. Open decisions (each has a default)

| # | Question | Default |
|---|---|---|
| OD-W1 | Lowest iOS supported | The app on iOS 15+; notifications on 16.4+ (Apple's minimum) |
| OD-W2 | Promote the PWA to Android members? | No; Android keeps the Play app |
| OD-W3 | Face ID / Touch ID | Not in v1 (WebAuthn later) |
| OD-W4 | Attendance marking on iPhone | Not in v1; message to use Android or the office (a JS QR reader could add it later) |
| OD-W5 | Continuing an interrupted recording | Not possible on the web: keep the part recorded, offer upload or record again |
| OD-W6 | Testbed address | `console.esamithi.com/iphone/`, excluded from basic auth |
| OD-W7 | How members learn the link | An office notice plus a QR poster with the society code pre-filled |

---

## 14. Risks and mitigations

| Risk | Mitigation |
|---|---|
| Safari clears website storage after 7 days without use | The sign-in is a server cookie (not cleared); profiles can be re-entered without a PIN (§3.3). Home Screen apps are not subject to the 7-day rule. |
| `react-native-web` differences on iPhone (keyboard, gestures, scroll) | The W1 checklist (§4), WebKit e2e and a real-iPhone test before production |
| iOS stops recordings on lock or call | Wake lock, the 10-second save to IndexedDB, and clear recovery (WEB-SEC-3/4) |
| Web push reliability on iOS | Notices remain the guaranteed path (WEB-PUSH-6); push is an upgrade, as on Android |
| First load on a slow connection | Static export, code splitting per route, fonts subset, the service worker caches after the first visit |
| A web build accidentally changing the Android app | Platform code only in `*.web.ts`; `fingerprint:compare` before every OTA; Android typecheck and gates on every change |
