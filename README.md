# AI Expense Agent

A local-first personal expense tracker with a natural-language agent. This is
**Phase 1 (web MVP)** of a project that will eventually run on Android with
real SMS reading. This document is both the README and the acceptance-test
checklist — the project is not "done" until the checklist at the bottom is
checked off against a real browser, on a real phone.

---

## What it does

- Tracks expenses and income in a local ledger that works fully offline.
- Lets you paste a bank/payment SMS and turns it into a structured
  transaction (simulating the future Android SMS pipeline — see
  [SMS permission limitations](#sms-permission-limitations)).
- Categorizes transactions automatically using merchant memory and keyword
  rules, and asks you to clarify anything it isn't confident about.
- Remembers your answers ("ABC → Medical") so it doesn't ask twice.
- Answers plain-English questions about your spending ("How much did I
  spend on food this month?") with an exact number pulled from the ledger,
  plus the list of transactions behind that number.

## What it deliberately does **not** do (yet)

- It cannot read your phone's SMS inbox — no web browser can. That's why
  there's a paste-SMS box instead of automatic detection. See the
  [Android roadmap](#android-roadmap).
- It does not sync across devices unless you explicitly wire up Firebase —
  see [Local mode vs. sync mode](#local-mode-vs-sync-mode).
- It does not call an external AI model for the agent (see next section) —
  that's a deliberate architecture choice, not a missing feature.

---

## Architecture

```
index.html            single-page shell: all views live in one HTML file
css/styles.css         design system (tokens, layout, components)
js/
  utils.js             id generation, hashing, currency/date formatting
  db.js                the ONLY module that touches IndexedDB
  parser.js             SMS text -> structured fields
  categorization.js     merchant memory + keyword rules -> category
  ledger.js              validation + dedup + category pipeline, used by
                          both manual entry and SMS import
  agent.js               natural-language question -> filter -> exact query
  demoData.js             "Load Demo Transactions" / "Clear Demo Data"
  ui.js                   DOM rendering only, no business logic
  app.js                  event wiring + orchestration, boots the app
```

No build step, no framework, no bundler. Open `index.html` (or the deployed
URL) and it runs.

### Why vanilla JS, IndexedDB, no backend

The brief calls for a maintainable, local-first MVP that can later become an
Android app via Capacitor. A backend server would need hosting, would be a
new thing to keep running for a family-testing MVP, and would work against
the "local-first" requirement — the ledger has to work with no network at
all. IndexedDB is the standard local, structured, offline-capable database
available to every browser and to a Capacitor WebView, so the same storage
code can carry over largely unchanged into the Android build.

### Exact financial-query architecture

This is the most important architectural rule in the project: **the agent
is never allowed to invent a number.**

```
user question
   -> intent understanding      (js/agent.js: parseQuery)
   -> structured filter          { category, dateRange, merchant, amountFilter }
   -> IndexedDB                  (js/db.js: getAllTransactions)
   -> exact matching transactions (js/agent.js: applyFilter)
   -> exact sum, computed in JS   (js/agent.js: sum)
   -> plain-language formatting   (js/agent.js: ask, describeScope)
```

The "intent understanding" step is a deterministic keyword/regex parser, not
a call to a hosted language model. Two reasons:

1. **Security** — this is a static site with no server. Any API key put in
   frontend JavaScript is visible to anyone who opens dev tools. The
   correct way to call a real LLM API is through a backend that holds the
   secret key; that backend doesn't exist yet in this MVP (see
   [Future: swapping in a real AI provider](#future-swapping-in-a-real-ai-provider)).
2. **Correctness** — every example question in the spec (date ranges,
   categories, merchants, amount thresholds, "spent the most",
   "increased the most") is fully answerable by pattern matching, so there
   is no need to trade determinism for a feature that isn't needed yet.

Whatever produces the structured filter — this parser today, or a real LLM
call later — the boundary is the same: only `applyFilter` + `sum` are
allowed to touch the numbers, and the UI always exposes the exact
transaction list behind every total ("Show proof").

### Categorization pipeline

```
merchant name
   -> normalize (lowercase, strip punctuation)
   -> known merchant mapping (merchant memory, user-confirmed)   confidence 0.95
   -> keyword/rule matching (starter list of well-known merchants) confidence 0.7
   -> none of the above -> status: needs_review, category: "Uncategorized"
```

`needs_review` transactions show up in the **Needs your attention** queue
and, once, as a "Quick clarification" prompt when you open the app. Once you
answer, the app can remember the mapping so the same merchant is
auto-classified next time — it will not ask again unless you delete that
mapping in **Memory**.

---

## Data model

Each transaction (see `js/ledger.js` / `js/db.js`):

```js
{
  id: "txn_...",                 // unique id
  date: "2026-09-04",            // ISO date
  time: "14:15",
  amount: 34,
  merchant: "ABC Medical Store",
  category: "Medical",
  narration: "Medical purchase at ABC Medical Store",
  paymentMethod: "Unknown",      // UPI | Debit Card | Credit Card | Cash | Bank Transfer | Unknown
  transactionType: "expense",    // expense | income | refund
  source: "sms_import",          // manual | sms_import | demo
  originalSms: "Your account has been debited...", // null if not from SMS
  createdAt: "2026-09-04T08:45:00.000Z",
  updatedAt: "2026-09-04T08:45:00.000Z",
  hash: "h_1a2b3c",               // fingerprint for duplicate detection
  confidence: 0.95,               // categorization confidence, 0-1
  categorySource: "merchant_memory", // merchant_memory | keyword_rule | user_confirmed | manual | needs_review
  status: "confirmed",            // confirmed | needs_review
  isDemo: false,
}
```

Validation (`js/ledger.js: validate`) rejects a transaction if the amount
isn't a positive number, the date isn't `YYYY-MM-DD`, the merchant is empty,
or the transaction type / payment method isn't one of the known values —
malformed transactions never reach IndexedDB.

## Duplicate detection

A hash is computed from `amount + date + normalized merchant + transaction
type` (see `js/utils.js: hashTransaction`). Importing the same SMS twice (or
manually re-entering the same transaction) is flagged as a possible
duplicate before it's saved, and you have to explicitly choose "Add
anyway" to create it a second time.

## Unknown merchant memory & clarification queue

1. A transaction with an unrecognized merchant is saved with
   `status: "needs_review"` — it is never silently guessed into a category.
2. It appears in **Needs your attention** and, once per app session, in a
   "Quick clarification" prompt.
3. You pick (or type) a category. If you check "remember this," the
   normalized merchant name is stored in the `merchantMemory` IndexedDB
   store, mapped to that category.
4. Every future transaction from that merchant is categorized automatically
   from `merchantMemory` with 0.95 confidence and never asks again — unless
   you delete the mapping on the **Memory** tab.

---

## Privacy & security

- All transaction data, merchant memory, and categories live in this
  browser's IndexedDB, **on this device only**. Nothing is uploaded
  anywhere by default.
- Pasted SMS text is stored locally as `originalSms` on the resulting
  transaction (so you can see exactly what it was parsed from) and is never
  sent to a server — there is no server in this MVP.
- Sensitive fields are not written to the browser console.
- No API keys are embedded in this codebase. If a real AI provider is
  added later, see [Future: swapping in a real AI provider](#future-swapping-in-a-real-ai-provider)
  for how to do that without exposing a secret key in frontend code.
- Firebase Authentication, if you choose to add it, is **optional** — the
  local ledger works with zero configuration and zero account.

## Offline support

After the first page load, the app works fully offline for:

- viewing the dashboard and ledger
- adding, editing, and deleting transactions manually
- filtering/searching/sorting the ledger
- category totals and the "needs review" queue
- resolving unknown merchants and editing merchant memory

The chat agent also works offline, because it queries IndexedDB directly and
does not call any network API in this MVP. The small "Online / Offline"
pill in the header reflects `navigator.onLine` so you can see this for
yourself while testing with Wi-Fi off.

## Local mode vs. sync mode

**This MVP ships in local mode only.** Each phone/browser has its own,
completely separate IndexedDB ledger. If you paste an SMS on your phone, it
will **not** appear on your brother's or mom's phone. There is no sync
layer in this codebase yet — Firestore sync is not implemented, so nothing
here claims otherwise. If cloud sync is added in a future phase, this
section will be updated to say exactly what gets uploaded and when.

---

## Local development

No build tools required. You need a static file server (opening
`index.html` directly with `file://` will break IndexedDB in some browsers,
so serve it over `http://`):

```bash
cd ai-expense-agent
python3 -m http.server 8080
# then open http://localhost:8080
```

or with Node:

```bash
npx serve .
```

## Deployment (GitHub Pages)

1. Push this folder to a GitHub repository.
2. In the repo, go to **Settings → Pages**, set the source to the branch
   (e.g. `main`) and root folder.
3. GitHub gives you a URL like `https://yourname.github.io/ai-expense-agent/`.
4. Share that link with your family for testing — each person's browser
   gets its own local ledger (see [Local mode vs. sync mode](#local-mode-vs-sync-mode)).

Netlify works the same way: drag-and-drop the folder onto Netlify, or
connect the GitHub repo — no build command is needed since there's no
bundler.

## Testing instructions

1. Open the deployed link (or `localhost`) on your phone and on a desktop
   browser.
2. Tap **Load Demo Transactions** on the dashboard to get realistic sample
   data, including two intentionally-unknown merchants so you can test the
   clarification flow.
3. Work through the [Acceptance tests](#acceptance-tests) below in order.
4. Tap **Clear Demo Data** when done — this only removes records flagged
   `isDemo: true`; it will never touch transactions you entered or imported
   for real.

## Multi-device testing

Every phone that opens the link starts with an empty, independent ledger.
When testing with family:

- Confirm each person's transactions stay on their own phone (expected —
  this is local mode).
- Do not report "sync doesn't work" as a bug; there is no sync in this
  version. If you want shared/synced data, that's a Phase 6+ feature to
  design deliberately (see [Firebase configuration](#firebase-configuration)).

## Firebase configuration

Firebase is **not required** for the local ledger to work. If you choose to
add Firebase Authentication later:

- Keep authentication logic in its own module, separate from `db.js`.
- Do not gate any local-ledger feature (view/add/edit/delete/search) behind
  being signed in.
- If you later add Firestore sync, document in this section exactly which
  fields are uploaded, when, and to whom they're visible — do not sync
  transaction data silently.

## Future: swapping in a real AI provider

`js/agent.js` isolates all "understand the question" logic behind
`parseQuery()`. To add a real LLM:

1. Stand up a minimal backend endpoint that holds the API key server-side
   (never in this frontend code).
2. Have that endpoint accept the question text and return the same
   structured filter shape `parseQuery()` already returns:
   `{ intent, dateRange, category, merchant, amountFilter }`.
3. Swap the body of `parseQuery()` for a `fetch()` call to that endpoint.
4. Leave `applyFilter()` and `sum()` untouched — they're what guarantees the
   agent can't invent a number, regardless of what produces the filter.

---

## Known limitations

- The SMS parser (`js/parser.js`) handles common bank SMS phrasings
  (amount with ₹/Rs., dd/mm/yy or dd-Mon-yyyy dates, hh:mm am/pm times,
  debited/credited wording, UPI/card/cash/transfer mentions) but is not
  exhaustive — banks use many formats. Unrecognized fields fall back to
  sensible defaults (today's date, "Unknown Merchant", "Unknown" payment
  method) and are flagged for review rather than guessed silently.
- The chat agent's natural-language understanding is rule-based, not a
  general-purpose LLM — it covers every example question in the spec but
  is not guaranteed to parse arbitrary free-form phrasing.
- There is no cloud sync in this version (see above).
- There is no automated test suite shipped in the browser bundle; the
  logic was verified with a Node-based test harness (see next section)
  that loads the real `js/*.js` files against `fake-indexeddb` and runs
  the exact Section-35 demonstration scenario plus the duplicate-detection,
  unknown-merchant, and agent-query flows — 33 checks, all passing at the
  time of writing.

## Android roadmap

Do not build the AAB until the [Acceptance tests](#acceptance-tests) below
all pass on real phones. The planned path:

```
this web app
   -> wrapped in Capacitor
   -> Android WebView
   -> Kotlin native module requests SMS_RECEIVE / READ_SMS permission
   -> native listener captures bank/payment SMS
   -> same js/parser.js logic (or a ported equivalent) parses it
   -> same js/ledger.js pipeline creates the transaction
   -> same js/agent.js answers questions
```

### SMS permission limitations

- Android SMS permissions (`RECEIVE_SMS`, `READ_SMS`) are sensitive and
  gated by Google Play policy — Play restricts apps that aren't a default
  SMS/dialer app from requesting broad SMS access, with narrow exceptions.
  This must be checked against current Play policy before submission; the
  app should not promise "automatic processing of every SMS" without first
  confirming what Play actually allows for this app's category.
- Expect to request a narrower permission scope, explain the exact use case
  in the Play Console questionnaire, and possibly ship a
  "paste SMS manually" fallback (i.e., this web MVP's import screen)
  inside the Android app too, for anyone who declines the permission.

### Capacitor roadmap

- `npx cap init`, `npx cap add android`, point Capacitor at this existing
  `index.html`/`css`/`js` folder as the web asset directory — no rewrite.
- Add a Capacitor plugin (or a small custom native plugin) for SMS
  listening; bridge its output into the existing `js/parser.js` +
  `js/ledger.js` pipeline via `window.postMessage`-style calls.

### AAB roadmap

Only after every item in [Acceptance tests](#acceptance-tests) is checked:

1. Build and test the Capacitor-wrapped app in Android Studio (debug build).
2. Test SMS permission request/denial flows on a real device.
3. Test the same parsing/categorization/agent flows against real bank SMS.
4. Only then generate a signed AAB for internal testing distribution.

## Future improvements

- Spending trend chart (weekly/monthly line chart) on the dashboard.
- CSV export of the ledger.
- A real LLM-backed agent for free-form questions beyond the current
  pattern set (see [Future: swapping in a real AI provider](#future-swapping-in-a-real-ai-provider)).
- Optional Firestore sync with an explicit, documented data-sharing model.
- Recurring-transaction detection (e.g. recognizing monthly bills).

---

## MVP STATUS

- [x] Core ledger
- [x] IndexedDB
- [x] Manual entry
- [x] SMS parser
- [x] Categorization
- [x] Merchant memory
- [x] Duplicate detection
- [x] AI agent (deterministic NLU; see architecture note above)
- [x] Exact ledger queries
- [x] Proof/supporting transactions
- [x] Mobile responsive
- [x] Offline support
- [ ] Deployment — you need to push this to GitHub/Netlify yourself and
      confirm the live URL loads correctly; not yet marked complete because
      it hasn't been deployed to a live URL as part of this build.
- [ ] Multi-device testing — needs to happen on your and your family's
      actual phones; not something that can be marked complete without
      real devices.

---

## Acceptance tests

The project is not considered complete until all of these pass, on a real
deployed link, on a real phone.

### Test 1 — Manual expense
- [ ] Add ₹34 at "ABC Medical Store" via **Ledger → + Add expense**
- [ ] Refresh the page
- [ ] Transaction still exists in the ledger

### Test 2 — SMS parsing
- [ ] Go to **Import**, paste: `Your account has been debited for Rs.34/- at ABC Medical Store on 04/09/26 at 2:15 PM.`
- [ ] Tap **Process Transaction**
- [ ] Amount extracted correctly (₹34)
- [ ] Merchant extracted correctly (ABC Medical Store)
- [ ] Date extracted correctly (04 Sep 2026)
- [ ] Transaction created and visible in the ledger

### Test 3 — Categorization
- [ ] A transaction at a merchant containing "Medical Store" becomes category "Medical"
- [ ] A transaction at "McDonald's" becomes category "Food"

### Test 4 — Duplicate detection
- [ ] Import the same SMS twice
- [ ] The app shows "Possible duplicate transaction detected" on the second attempt
- [ ] Only one transaction exists unless you explicitly tap "Add anyway"

### Test 5 — Unknown merchant
- [ ] Import or manually enter ₹66 from merchant "ABC" with no category
- [ ] It appears in **Needs your attention** (and/or the clarification prompt on next app open)
- [ ] Choose a category (e.g. Medical) and confirm "remember this merchant"
- [ ] The mapping appears on the **Memory** tab: ABC → Medical
- [ ] A new transaction from "ABC" is classified automatically without asking again

### Test 6 — Agent
- [ ] Go to **Agent**, ask "Show my medical expenses this month"
- [ ] The exact matching transaction(s) appear
- [ ] The exact total is shown
- [ ] Tapping "View supporting transactions" shows the ledger rows behind the total

### Test 7 — Date query
- [ ] Ask "Show expenses from September 1 to September 4"
- [ ] Only transactions in that date range appear

### Test 8 — Persistence
- [ ] Close the browser completely
- [ ] Reopen the link
- [ ] All previously entered data is still there

### Test 9 — Mobile
- [ ] Test on an actual Android phone browser
- [ ] No horizontal scrolling/overflow anywhere
- [ ] All buttons are easily tappable
- [ ] Bottom navigation stays usable with the on-screen keyboard open on forms

### Test 10 — Multi-device
- [ ] Open the link on a second phone
- [ ] Confirm data is local to each device (not synced) — this is expected
      behavior in this version, not a bug (see [Local mode vs. sync mode](#local-mode-vs-sync-mode))
