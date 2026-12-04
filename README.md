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
  (same ranges as the website's offline form). Signing in itself still needs the internet.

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
