# MED desktop (Phase 1)

The MED desktop app, built with Tauri 2, installed from the Microsoft Store (the Store signs the MSIX, so Smart App Control lets it run).

- **Phase 0** proved the Store install with Smart App Control on, and local storage inside the MSIX package.
- **Phase 1** (this version) links the computer to a hospital and lets staff sign in by name and code through the hospital's
  sync gateway (`apps/hospital/src/app/api/sync/v1`). No database credentials and no patient data are kept on the computer yet.

How it is linked: on the website, the hospital account (two-step session) opens Staff, "Link the desktop app", picks the device role
and duration, and gets a 10-character code that works once within 10 minutes (migration 7200). The code is typed into the app, which
receives its own device token. The token is kept in Windows Credential Manager and never reaches the screens; a person's code
session is kept in memory only, so closing the app signs them out. Plan: `/mnt/project-files/native-app/MED-desktop-app-plan.md`.

## Layout

- `ui/`: the static screens (no build step): link, names, code, own new code, signed in.
- `src-tauri/`: the Rust shell. Commands: `status`, `pair`, `roster`, `sign_in`, `change_pin`, `sign_out`.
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

Version: `0.1.<run number>.0` (the Store requires the last part to be 0).
