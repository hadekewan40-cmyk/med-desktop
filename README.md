# MED desktop (Phase 2, with offline vitals)

The MED desktop app, built with Tauri 2, installed from the Microsoft Store (the Store signs the MSIX, so Smart App Control lets it run).

- **Phase 0** proved the Store install with Smart App Control on, and local storage inside the MSIX package.
- **Phase 1** links the computer to a hospital and lets staff sign in by name and code through the hospital's
  sync gateway (`apps/hospital/src/app/api/sync/v1`).
- **Phase 2** (this version) adds the encrypted local database (`src-tauri/store`, crate `med-store`): SQLCipher, one file
  `med.db` in the app's data folder, its 32-byte key kept in Windows Credential Manager (`MED` / `db-key`). Every recorded action
  is an event that cannot be changed or deleted (database triggers enforce it). Waiting events go to `POST /api/sync/v1/events`
  every 30 seconds, or on "Send now", 25 at a time; the server's answer per event marks it sent, held for review, rejected, or
  waiting for another try (50 tries at most). If the key is missing while the file exists, the app refuses to open it rather
  than replace it. No database credentials are kept on the computer.
- **Offline vitals**: after signing in, the app fetches the person's downtime copy from `GET /api/sync/v1/snapshot` (the same
  copy the linked browser gets: inpatients, today's visits, allergies, current medicines, and what the person may record in each
  branch) and keeps it in the encrypted database, for that person only and for 72 hours, refreshed every 5 minutes. The home
  screen lists those patients from the copy, so it works without the internet, and "علامات حيوية" records vitals as an event
  (same ranges as the website's offline form). "جرعة" records a dose against one of the patient's prescriptions in the copy
  (given, held, refused, unavailable; a reason is required unless given), with the allergies shown above the form. The hospital
  charts it on sending; a double dose or a changed prescription is still charted and opens a review case.
  "ملاحظة" saves a nursing or progress note as a draft that its author reviews and signs online, and booked visits can be
  checked in (normal or urgent). "سوائل" records intake or output (kind and ml) at the time it happened, and "المهام" lists
  the admission's open care tasks from the copy (overdue or due in the next 12 hours) with a "تمّت" button; a repeating task
  gets its next one on sending, a task already done elsewhere is answered "duplicate", and a task stopped meanwhile is held for
  review. "تقييم" records a nursing assessment (fall risk, pressure injury risk, Glasgow) with the same items as the website and
  shows the score and risk as it is filled; the hospital scores it again. Fluids, tasks and assessments need migration 7300 on
  the hospital database and the nursing care permission. The copy also lists the emergency department's patients (most serious
  first); "فرز" records a triage level 1 to 5 at the time it was given. It never replaces a later level recorded at the hospital:
  both are kept and a review case opens (urgent if the offline level was more serious). Eight event kinds in all (vitals, dose,
  note, check-in, fluid, task_done, assessment, triage).
- **Laboratory (migration 7400)**: "عينات" on a patient lists their lab orders still waiting for a sample, with "جُمعت" (the
  hospital gives the accession number when it arrives); the dock's flask lists the branch's samples not verified yet, and
  "نتائج" types results with the normal range and a live high/low flag. Results are saved as entered: verification and the
  critical-value alerts stay on the website with a second person. 7400 also adds the module hook (offline.kinds plus one
  subject and one apply function per kind), so each next module adds rows and functions instead of rewriting submit_event.
- **Pharmacy (migration 7500)**: the dock's pill lists the branch's prescriptions waiting to be dispensed (quantity, dose,
  priority, allergies); "صرف" shows the quantity against the stock on record and saves the dispense with an optional note and
  override reason. What was handed out is never refused later: a stopped or changed prescription or a safety warning found on
  sending opens an urgent case, and a shortfall in stock on record opens a stock case (no batch goes negative). Controlled
  medicines are never offered: they are dispensed on the website with a witness, and the database refuses them too.
- **Orders (migration 7600)**: "طلب" on a patient writes a prescription (from the hospital's medication list), a lab test (from
  the test list), an imaging study, a procedure or a referral, and lists the visit's active orders with "إيقاف" (needs a reason).
  An order written offline has not been acted on, so it is HELD for the doctor when it no longer fits: a safety warning found on
  sending without a reason given (urgent case, nothing placed), or a visit closed meanwhile. A stop that arrives after the order was
  done (a medicine already dispensed) opens an urgent case so the ward and the pharmacy hear of it.
- **Imaging (migration 7700)**: the dock's scan icon lists the branch's imaging requests not reported yet. "تم التصوير" records the
  images at the time taken (device, technique, contrast and its amount), opening a walk-in study if none was booked; "لم يُجرَ"
  sends the request back to the worklist with a reason; "مسودة تقرير" saves a draft report. Signing stays on the website (a critical
  finding must name who was told). A request cancelled or a visit closed meanwhile is held for the department to enter by hand
  (urgent when contrast was given); a report signed or redrafted online meanwhile is never overwritten.
- **Blood transfusion (migration 7800)**: the dock's hand-and-heart lists the blood units issued to the branch's patients. For a
  transfusion already started: "علامات" (15 minutes, during, after; pulse, blood pressure and temperature at least), "إنهاء" (volume
  given) and "تفاعل" (type, severity, signs; a serious reaction always stops it and opens an urgent case). The bedside check before
  starting needs two different people each signed in, so it stays on the website or on the paper downtime form; the blood bank
  itself (groups, crossmatch, issue) stays online. Records that do not match the system (not started there, already ended) are held.
- **Theatre and anaesthesia (migration 7900)**: the dock's bandage lists the branch's operations for today. Each row offers only the
  next step, like the website: the checklist before the room, the time-out, entering the room, starting and ending (the operation
  note is required), the sign-out, recovery and closing; for the anaesthetist, induction, the anaesthesia chart (vitals, drug, fluid,
  loss, airway, note), emergence, the Aldrete recovery score and discharge from recovery (last score 9 or more). Each step is stamped
  when it happened; a step that no longer fits the case in the system is held with a case.
- **Early warning and intensive care (migration 8000)**: where the visit has early-warning data, the vitals form also asks for the
  level of consciousness (ACVPU) and oxygen, and shows the NEWS2 score and what to do at once (the same points and the hospital's
  cut-offs; the hospital scores it again on sending). A raised score that opens an alert also opens an urgent case. Open alerts show
  on the patient with "الإنذار" to record the response (closing stays online). The dock's heartbeat lists the ICU patients: vitals,
  ventilation settings and an SBAR handover, each at its own time; accepting a handover stays online. A record for a stay that ended
  meanwhile is held.
- **New patients, emergency arrivals and births (migration 8100)**: "مريض جديد" registers a patient (or an unidentified one) and can
  open an emergency visit at once. Both get ids made on this computer, so the triage and vital signs recorded next already point at
  them; the file number is given when they reach the hospital. Someone with the same name and birth date opens a merge case. "ولادة"
  on a woman's visit records a birth with its time. A second emergency visit for a patient already in the department is held.
- **Beds, emergency outcomes, discharge and appointments (migration 8200)**: "سرير" / "نقل سرير" from the branch's free beds,
  "بدء الرعاية" and "قرار" in the emergency department (an admission can take a free bed), "خروج" from the ward (every discharge check
  of the website runs on sending; a refusal is held with its reason), and "غياب" / "إلغاء" for booked appointments. Each is dated when
  it happened. A bed taken meanwhile or an appointment that changed is held for review.
- **Cash desk, stores and deliveries (migration 8300)**: the "الصندوق" dock item lists issued invoices with money still due; "قبض"
  records a cash, card or transfer payment dated when the money was taken and shows a temporary receipt (the real receipt number comes
  back on sending). The "المخازن" dock item issues items from a store ("صرف"; a shortfall issues what is on record and opens a stock
  count case) and receives deliveries on sent supply orders ("استلام", with lot and expiry where needed). A voided or already paid
  invoice, or an order closed meanwhile, is held for review. Issuing invoices, claims, purchasing and the ledger stay online.
- **Downtime reports (no SQL)**: the "التقارير" dock item counts inpatients, emergency patients, today's appointments and open alerts
  from the saved copy (with what was recorded on this computer), and prints paper downtime lists: inpatients with allergies, the
  emergency board, today's appointments, due nursing tasks and samples waiting for results. Each sheet carries the hospital, the
  copy's time, the printing time and person, and a confidentiality line. Administration (staff, roles, settings) and financial
  reports stay online on purpose: changing who may do what without the server would bypass its checks.
- **Online sections (no SQL)**: the "الإدارة والمالية" dock item opens the sections that must be checked by the server at the
  moment of each write, so they are read and written LIVE and never queued: `online_read` / `online_write` (Rust) forward to
  `/api/sync/v1/online/<section>` with the device and code-session tokens, the section name a plain word and the body a flat
  object of form fields. The hospital runs the website's own server code for them (e.g. `src/server/billing-ops.ts`, shared with
  the web's billing action), as the signed-in person, so row-level security, branch scope, the code session's limits and every
  database rule apply. Without the internet these screens say so; the patient sections keep working offline.
  - **Billing**: finance dashboard (7/30/90 days, daily chart, aging, revenue by source, oldest unpaid), invoices (open/paid/all),
    one invoice (lines, prices on a draft, manual lines, currency, issue, payments with receipts, insurance split, void), prices
    (base currency, edit, stop/start, free items). Writes carry an idempotency key, so a retry never records twice.
  - **Insurance and claims**: claim totals and list (open/submitted/approved/rejected/paid), the insurer's answer (approve with an
    amount, reject with a reason, record its payment on the invoice), a claim from an issued insured invoice, and the insurers'
    coverage plans (add, edit, default, stop/start). Adding an insurer itself stays on the website.
  - **General ledger** (`online-finance.js`, `/online/finance`, `src/server/finance-ops.ts` shared with the web): summary
    (income, expenses, net, cash, receivables, payables, by account), expenses (record, void), journal (manual entries with
    balanced lines, reversal, per account), chart of accounts and trial balance (add, rename, stop), monthly close (close in
    order, reopen from the newest with a reason), tax types and report, exchange rates. Dates are day/month/year fields.
  - **Roster and payroll** (`online-staff.js`, `/online/roster` + `/online/payroll`, `roster-ops.ts` / `payroll-ops.ts` shared
    with the web): week grid (add, cancel, copy last week), my shifts with clock in/out, leave requests and decisions, shift
    types; the month's payroll (prepare / work out again, bonuses and deductions), pay rates, my payslips. Approving, paying and
    voiding payroll and changing pay rates are refused to a code session by the database (`mh_private.desk_blocked`): with the
    full account signed in, the payroll section reads and writes as that account (`M.online.useFull`) and offers them; the same
    holds for every `admin.*` permission (staff, roles, settings, backup, import).
  - **Stores and purchasing** (`online-supply.js`, `/online/inventory`, `inventory-ops.ts` / `purchasing-ops.ts` shared with the
    web): each store's items with receive, issue, transfer, count correction, reorder level, expiry tracking and lots; new and
    edited stores and items; purchase orders (draft, lines with the supplier's last cost, send, close or cancel) and deliveries
    (quantity, cost, lot and expiry per line); suppliers; lots expiring in 30/60/90/180 days; stock value per store. A delivery's
    line fields travel as `q_<line id without hyphens>` because field names allow no hyphen; the route maps them back.
  - **Supplier invoices and payments** (`online-payables.js`, `/online/payables`, `payables-ops.ts` shared with the web): invoices
    against a purchase order with their match flags, lines (goods from the order or a charge on an expense account), "add all
    received", post (a mismatch needs approval and a reason), void; paying suppliers with withholding tax and refunds from them
    (amounts per invoice travel as `a_<invoice id without hyphens>`); ageing; payments and refunds with voiding; withholding tax
    by month and paying it to the tax office. Returns to the supplier sit on the purchase order in the stores section.
  - **Reports and audit log** (`online-reports.js`, `/online/reports` + `/online/audit`, read-only except the chain check):
    activity (visits per day, lab, pharmacy, billing, closed visits without an invoice over 7/30/90 days), the morning report
    (overnight totals, beds, appointments and lab, money, stock and alerts) and the Ministry of Health monthly report (ICD-10
    table, chapters, deaths, births, inpatient), each part only for someone allowed to read its data; the audit log with the same
    filters and paging as the web, event details, the latest fingerprint and "check the chain now". The registers with names, the
    report files and the audit export stay on the website (a code session may not export).
  - **Full account and staff** (`online-admin.js`, `/api/sync/v1/account`, `/online/staff`, `staff-ops.ts` shared with the
    web): the administration sections need permissions a code session never gets, so the person also signs in with their own
    MED account (email, password, two-step code) for the SAME person as the code session on this linked device. The tokens stay
    in the Rust process in memory only (`account_*` commands; the screens only learn "ready" and the name), are sent as
    `X-Med-Account` with `full: true` reads/writes, refresh themselves, and end on signing out, closing the app or 30 minutes
    without use. Two-step must already be set up on the website. Staff (roles, suspend, two-step resets), roles and
    permissions, hospital name, branches, time zone and sections.
  - **Devices and staff codes** (same section, `?v=devices`, `device-ops.ts` shared with the web): linked devices and unlinking,
    a one-time code to link another copy of the app, staff who sign in with a name and a code, and new codes. Linking THIS
    browser stays on the website.
  - **Backup** (`/online/backup`): the encrypted file of the whole hospital streams into the Downloads folder
    (`Gateway.online_download`: written as it arrives through a `.part` file, kept only when complete and starting with `MEDBAK`;
    never overwrites). The password encrypts the file on the server and is kept nowhere. The opening tool is on the website.
  - **Import** (`/online/import`, `import-ops.ts` shared with the web): the app sends the .xlsx / .csv file (up to 3 MB) and the
    server reads it with the website's own reader, then previews and imports exactly as the web. Templates and larger files: website.
- **Offline sign-in**: after a person signs in with the internet using their own code, an Argon2id hash of the code (never the
  code) is kept in the encrypted database for 72 hours. Without the internet the names screen lists those people, and the code
  is checked against the hash: 5 wrong codes lock that person on this computer for 15 minutes, even across restarts. Records
  made offline wait; when the hospital answers again the app opens the real session with the code held in memory, then sends
  them. If the hospital refuses the code by then (changed or reset), the offline session ends and the hash is forgotten.
  Each person's events are sent only in their own session, so records are always written as their author. Unlinking the
  device forgets every hash and the downtime copy (recorded events stay). The first sign-in on a computer needs the internet.

How it is linked: on the website, the hospital account (two-step session) opens Staff, "Link the desktop app", picks the device role
and duration, and gets a 10-character code that works once within 10 minutes (migration 7200). The code is typed into the app, which
receives its own device token. The token is kept in Windows Credential Manager and never reaches the screens; a person's code
session is kept in memory only, so closing the app signs them out. Plan: `/mnt/project-files/native-app/MED-desktop-app-plan.md`.

## Layout

- `ui/`: the static screens (no build step): link, names, code, own new code, signed in.
- `src-tauri/`: the Rust shell. Commands: `status`, `pair`, `roster`, `sign_in`, `change_pin`, `sign_out`, `queue_status`,
  `record_event`, `sync_now`, `patients`, `refresh_patients`.
- `src-tauri/store/`: `med-store`, the encrypted local event log and send queue. `cargo test -p med-store` runs on any computer.
- `src-tauri/sync/`: `med-sync`, the gateway client (HTTPS only; Windows and macOS use the system TLS). Tested on its own:
  `cargo test -p med-sync` runs on any computer, without WebView.
- `msix/`: the package manifest template and `identity.json` (Partner Center identity values).

The address defaults to https://medflow.dpdns.org; a build can point elsewhere with the `MED_SYNC_BASE` environment variable.

## Build

The GitHub Actions workflow `.github/workflows/desktop-msix.yml` builds on `windows-latest`:
Tauri release exe → MSIX layout (exe + Store icons + manifest) → `makeappx pack` → unsigned `MED-x64.msix` artifact.
The package is left unsigned on purpose: Partner Center signs MSIX on submission. It cannot be sideloaded as is.

Before the first Store upload, put the three Product identity values from Partner Center into `msix/identity.json`
(Identity Name, Publisher `CN=...`, Publisher display name). The workflow refuses placeholders only when run with `store: true`.

Version: `0.2.<run number>.0` (the Store requires the last part to be 0).
