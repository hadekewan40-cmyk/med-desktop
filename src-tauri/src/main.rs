// MED desktop. Phase 1: the app is linked to a hospital with a one-time code and staff sign in with their name and code, through the
// hospital's sync gateway (med-sync, /api/sync/v1). Phase 2: an encrypted local database (med-store, SQLCipher) keeps what is recorded
// as append-only events, and a queue sends them when the hospital answers, without duplicates. No database credentials are kept here.
// Tokens and keys never reach the screens: the device token and the database key live in Windows Credential Manager, the code session
// only in memory, so closing the app signs the person out.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use med_store::{Counts, EventResult, Store};
use med_sync::{Gateway, Roster, Staff, SyncError, DEFAULT_BASE};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::{Manager, State};

const KEYRING_SERVICE: &str = "MED";
const KEYRING_DEVICE: &str = "device-token";
const KEYRING_DB_KEY: &str = "db-key";
const SYNC_EVERY_SECS: u64 = 30;
const SYNC_BATCH: usize = 25;
/// The downtime copy is fetched again this often while someone is signed in (and at once after signing in, or on request).
const SNAPSHOT_EVERY_MS: i64 = 5 * 60_000;

struct Desk {
    token: String,
    user: String,
    name: String,
    must_change_pin: bool,
}

struct AppState {
    gateway: Gateway,
    desk: Mutex<Option<Desk>>,
    staff: Mutex<Vec<Staff>>,
    /// The encrypted local database; `None` with a reason when it could not be opened (the file is never replaced).
    store: Mutex<Result<Store, String>>,
    /// One sending round at a time.
    syncing: tokio::sync::Mutex<()>,
    /// When the downtime copy was last fetched in this run (0: not yet).
    snapshot_at: Mutex<i64>,
}

/// What the screens may know: names only, never a token.
#[derive(Serialize, Deserialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
struct DeviceInfo {
    hospital: String,
    device: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Status {
    linked: bool,
    hospital: Option<String>,
    device: Option<String>,
    person: Option<String>,
    must_change_pin: bool,
}

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

/// Writes to a temporary file first and renames it over the target, so a failed
/// write never leaves the previous file empty or half written.
fn write_atomic(path: &Path, text: &str) -> std::io::Result<()> {
    let tmp = path.with_extension("tmp");
    if let Err(e) = fs::write(&tmp, text) {
        let _ = fs::remove_file(&tmp);
        return Err(e);
    }
    fs::rename(&tmp, path)
}

fn info_file(app: &tauri::AppHandle) -> Result<PathBuf, SyncError> {
    let dir = app.path().app_data_dir().map_err(|_| SyncError::Failed)?;
    fs::create_dir_all(&dir).map_err(|_| SyncError::Failed)?;
    Ok(dir.join("device.json"))
}

fn device_entry() -> Result<keyring::Entry, SyncError> {
    keyring::Entry::new(KEYRING_SERVICE, KEYRING_DEVICE).map_err(|_| SyncError::Failed)
}

fn device_token() -> Option<String> {
    device_entry().ok()?.get_password().ok()
}

fn device_info(app: &tauri::AppHandle) -> Option<DeviceInfo> {
    let text = fs::read_to_string(info_file(app).ok()?).ok()?;
    serde_json::from_str(&text).ok()
}

/// The hospital unlinked this device (or the link ended): forget the token and everyone signed in.
fn forget_device(app: &tauri::AppHandle, state: &AppState) {
    if let Ok(e) = device_entry() {
        let _ = e.delete_credential();
    }
    if let Ok(f) = info_file(app) {
        let _ = fs::remove_file(f);
    }
    *lock(&state.desk) = None;
    lock(&state.staff).clear();
}

fn status_of(app: &tauri::AppHandle, state: &AppState) -> Status {
    let linked = device_token().is_some();
    let info = if linked { device_info(app) } else { None };
    let desk = lock(&state.desk);
    Status {
        linked,
        hospital: info.as_ref().map(|i| i.hospital.clone()),
        device: info.map(|i| i.device),
        person: desk.as_ref().map(|d| d.name.clone()),
        must_change_pin: desk.as_ref().is_some_and(|d| d.must_change_pin),
    }
}

/// A refused device token means the link is over, whatever call noticed it.
fn on_error(app: &tauri::AppHandle, state: &AppState, e: SyncError) -> SyncError {
    if e == SyncError::Device {
        forget_device(app, state);
    }
    if e == SyncError::Ended {
        *lock(&state.desk) = None;
    }
    e
}

#[tauri::command]
fn status(app: tauri::AppHandle, state: State<'_, AppState>) -> Status {
    status_of(&app, &state)
}

#[tauri::command]
async fn pair(app: tauri::AppHandle, state: State<'_, AppState>, code: String) -> Result<Status, SyncError> {
    let p = state.gateway.pair(&code).await?;
    forget_device(&app, &state);
    device_entry()?.set_password(&p.token).map_err(|_| SyncError::Failed)?;
    let info = DeviceInfo { hospital: p.hospital, device: p.device };
    let text = serde_json::to_string(&info).map_err(|_| SyncError::Failed)?;
    write_atomic(&info_file(&app)?, &text).map_err(|_| SyncError::Failed)?;
    Ok(status_of(&app, &state))
}

#[tauri::command]
async fn roster(app: tauri::AppHandle, state: State<'_, AppState>) -> Result<Roster, SyncError> {
    let token = device_token().ok_or(SyncError::Device)?;
    let r = state.gateway.roster(&token).await.map_err(|e| on_error(&app, &state, e))?;
    *lock(&state.staff) = r.staff.clone();
    // The hospital may have renamed itself or the device: keep the names shown offline up to date.
    if let (Ok(f), Ok(text)) = (info_file(&app), serde_json::to_string(&DeviceInfo { hospital: r.hospital.clone(), device: r.device.clone() })) {
        let _ = write_atomic(&f, &text);
    }
    Ok(r)
}

#[tauri::command]
async fn sign_in(app: tauri::AppHandle, state: State<'_, AppState>, user: String, pin: String) -> Result<Status, SyncError> {
    let token = device_token().ok_or(SyncError::Device)?;
    let name = lock(&state.staff).iter().find(|s| s.id == user).map(|s| s.name.clone()).ok_or(SyncError::Wrong)?;
    let r = state.gateway.sign_in(&token, &user, &pin).await.map_err(|e| on_error(&app, &state, e))?;
    *lock(&state.desk) = Some(Desk { token: r.token, user, name, must_change_pin: r.must_change_pin });
    *lock(&state.snapshot_at) = 0;
    Ok(status_of(&app, &state))
}

#[tauri::command]
async fn change_pin(app: tauri::AppHandle, state: State<'_, AppState>, pin: String) -> Result<Status, SyncError> {
    let token = lock(&state.desk).as_ref().map(|d| d.token.clone()).ok_or(SyncError::Ended)?;
    state.gateway.change_pin(&token, &pin).await.map_err(|e| on_error(&app, &state, e))?;
    if let Some(d) = lock(&state.desk).as_mut() {
        d.must_change_pin = false;
    }
    Ok(status_of(&app, &state))
}

#[tauri::command]
async fn sign_out(app: tauri::AppHandle, state: State<'_, AppState>) -> Result<Status, SyncError> {
    let desk = lock(&state.desk).take();
    if let Some(d) = desk {
        // Best effort: offline, the session still ends here, and on the server when its time runs out.
        let _ = state.gateway.sign_out(&d.token).await;
    }
    Ok(status_of(&app, &state))
}

/// Opens the encrypted database, making its key on the very first start. If the file exists but its key is gone, nothing is
/// replaced: the error is shown, so recorded events are never thrown away by accident.
fn open_store(app: &tauri::AppHandle) -> Result<Store, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let path = dir.join("med.db");
    let entry = keyring::Entry::new(KEYRING_SERVICE, KEYRING_DB_KEY).map_err(|e| e.to_string())?;
    let key = match entry.get_password() {
        Ok(hex) => med_store::key_from_hex(&hex).ok_or("the database key is damaged")?,
        Err(keyring::Error::NoEntry) if !path.exists() => {
            let k = med_store::new_key();
            entry.set_password(&med_store::key_to_hex(&k)).map_err(|e| e.to_string())?;
            k
        }
        Err(keyring::Error::NoEntry) => return Err("the database key is missing on this computer".into()),
        Err(e) => return Err(e.to_string()),
    };
    Store::open(&path, &key).map_err(|e| format!("{e:?}"))
}

fn now_ms() -> i64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct QueueStatus {
    ready: bool,
    problem: Option<String>,
    counts: Counts,
}

fn queue_of(state: &AppState) -> QueueStatus {
    match &*lock(&state.store) {
        Ok(s) => QueueStatus { ready: true, problem: None, counts: s.counts().unwrap_or_default() },
        Err(e) => QueueStatus { ready: false, problem: Some(e.clone()), counts: Counts::default() },
    }
}

#[tauri::command]
fn queue_status(state: State<'_, AppState>) -> QueueStatus {
    queue_of(&state)
}

/// Records one event for the signed-in person. It is saved on this computer first, whatever the network does.
#[tauri::command]
fn record_event(state: State<'_, AppState>, kind: String, subject: String, payload: serde_json::Value) -> Result<String, SyncError> {
    let person = lock(&state.desk).as_ref().map(|d| d.user.clone()).ok_or(SyncError::Ended)?;
    let store = lock(&state.store);
    let s = store.as_ref().map_err(|_| SyncError::Failed)?;
    s.record(&kind, &subject, &payload, &person, now_ms()).map_err(|_| SyncError::Format)
}

/// One sending round: the oldest waiting events go to the gateway, and its answers are written back in one transaction.
async fn sync_round(app: &tauri::AppHandle, state: &AppState) -> Result<(), SyncError> {
    let _one = state.syncing.lock().await;
    let device = device_token().ok_or(SyncError::Device)?;
    let desk = lock(&state.desk).as_ref().filter(|d| !d.must_change_pin).map(|d| d.token.clone()).ok_or(SyncError::Ended)?;
    loop {
        let batch = match &*lock(&state.store) {
            Ok(s) => s.pending(SYNC_BATCH).map_err(|_| SyncError::Failed)?,
            Err(_) => return Err(SyncError::Failed),
        };
        if batch.is_empty() {
            return Ok(());
        }
        let sent = state.gateway.send_events(&device, &desk, &batch).await.map_err(|e| on_error(app, state, e))?;
        let results: Vec<EventResult> = sent.results.into_iter().filter_map(|v| serde_json::from_value(v).ok()).collect();
        let mut store = lock(&state.store);
        let s = store.as_mut().map_err(|_| SyncError::Failed)?;
        if let Some(server) = med_store::parse_iso_ms(&sent.server_time) {
            let _ = s.set_clock_offset(server - now_ms());
        }
        s.apply_results(&results).map_err(|_| SyncError::Failed)?;
        // Stop when the server answered only part of the batch or asked to try again later: those wait for the next round,
        // so one round never spins on the same events.
        let again = results.iter().any(|r| matches!(r, EventResult::NotDone { .. }));
        if again || results.len() < batch.len() {
            return Ok(());
        }
    }
}

/// Fetches the signed-in person's downtime copy and keeps it in the encrypted database. A copy that names someone else is refused.
async fn refresh_snapshot(app: &tauri::AppHandle, state: &AppState) -> Result<(), SyncError> {
    let device = device_token().ok_or(SyncError::Device)?;
    let (desk, user) = lock(&state.desk).as_ref().filter(|d| !d.must_change_pin).map(|d| (d.token.clone(), d.user.clone())).ok_or(SyncError::Ended)?;
    let snap = state.gateway.snapshot(&device, &desk).await.map_err(|e| on_error(app, state, e))?;
    if snap.pointer("/user/id").and_then(serde_json::Value::as_str) != Some(user.as_str()) {
        return Err(SyncError::Failed);
    }
    let store = lock(&state.store);
    store.as_ref().map_err(|_| SyncError::Failed)?.save_snapshot(&user, &snap, now_ms()).map_err(|_| SyncError::Failed)?;
    *lock(&state.snapshot_at) = now_ms();
    Ok(())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Patients {
    /// The copy as the website builds it (src/offline/types.ts, Snapshot), or null when there is none for this person.
    snapshot: Option<serde_json::Value>,
    saved_at: Option<String>,
}

fn patients_of(state: &AppState) -> Result<Patients, SyncError> {
    let user = lock(&state.desk).as_ref().map(|d| d.user.clone()).ok_or(SyncError::Ended)?;
    let store = lock(&state.store);
    let found = store.as_ref().map_err(|_| SyncError::Failed)?.snapshot_for(&user, now_ms()).map_err(|_| SyncError::Failed)?;
    Ok(match found {
        Some((snap, at)) => Patients { snapshot: Some(snap), saved_at: Some(med_store::iso_ms(at)) },
        None => Patients { snapshot: None, saved_at: None },
    })
}

/// The patients this person may see, from the copy on this computer: it answers the same with or without the internet.
#[tauri::command]
fn patients(state: State<'_, AppState>) -> Result<Patients, SyncError> {
    patients_of(&state)
}

/// Fetches the copy now. Offline it answers `offline` and the copy already kept stays as it is.
#[tauri::command]
async fn refresh_patients(app: tauri::AppHandle, state: State<'_, AppState>) -> Result<Patients, SyncError> {
    refresh_snapshot(&app, &state).await?;
    patients_of(&state)
}

#[tauri::command]
async fn sync_now(app: tauri::AppHandle, state: State<'_, AppState>) -> Result<QueueStatus, SyncError> {
    sync_round(&app, &state).await?;
    Ok(queue_of(&state))
}

fn main() {
    let gateway = Gateway::new(option_env!("MED_SYNC_BASE").unwrap_or(DEFAULT_BASE)).expect("MED sync address");
    tauri::Builder::default()
        .manage(AppState {
            gateway,
            desk: Mutex::new(None),
            staff: Mutex::new(Vec::new()),
            store: Mutex::new(Err("not opened yet".into())),
            syncing: tokio::sync::Mutex::new(()),
            snapshot_at: Mutex::new(0),
        })
        .setup(|app| {
            let handle = app.handle().clone();
            *lock(&handle.state::<AppState>().store) = open_store(&handle);
            // Sends waiting events every 30 seconds while someone is signed in, and refreshes the downtime copy every 5 minutes;
            // offline both simply try again later.
            tauri::async_runtime::spawn(async move {
                loop {
                    tokio::time::sleep(std::time::Duration::from_secs(SYNC_EVERY_SECS)).await;
                    let state = handle.state::<AppState>();
                    let _ = sync_round(&handle, &state).await;
                    if now_ms() - *lock(&state.snapshot_at) >= SNAPSHOT_EVERY_MS {
                        let _ = refresh_snapshot(&handle, &state).await;
                    }
                }
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![status, pair, roster, sign_in, change_pin, sign_out, queue_status, record_event, sync_now, patients, refresh_patients])
        .run(tauri::generate_context!())
        .expect("MED could not start");
}

#[cfg(test)]
mod tests {
    use super::write_atomic;
    use std::fs;

    fn scratch(name: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("med-desktop-test-{}-{name}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn replaces_existing_text_and_leaves_no_temp_file() {
        let dir = scratch("replace");
        let file = dir.join("device.json");
        write_atomic(&file, "first").unwrap();
        write_atomic(&file, "second").unwrap();
        assert_eq!(fs::read_to_string(&file).unwrap(), "second");
        assert!(!file.with_extension("tmp").exists());
    }

    #[test]
    fn failed_write_keeps_previous_text() {
        let dir = scratch("failed");
        let file = dir.join("device.json");
        write_atomic(&file, "kept").unwrap();
        // A directory where the temporary file should go makes the write fail.
        fs::create_dir_all(file.with_extension("tmp")).unwrap();
        assert!(write_atomic(&file, "lost").is_err());
        assert_eq!(fs::read_to_string(&file).unwrap(), "kept");
    }
}
