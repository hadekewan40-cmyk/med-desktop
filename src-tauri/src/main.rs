// MED desktop, Phase 1: the app is linked to a hospital with a one-time code and staff sign in with their name and code, through the
// hospital's sync gateway (med-sync, /api/sync/v1). No database credentials and no patient data are kept here yet.
// Tokens never reach the screens: the device token lives in Windows Credential Manager, the code session only in memory, so closing
// the app signs the person out.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use med_sync::{Gateway, Roster, Staff, SyncError, DEFAULT_BASE};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::{Manager, State};

const KEYRING_SERVICE: &str = "MED";
const KEYRING_DEVICE: &str = "device-token";

struct Desk {
    token: String,
    name: String,
    must_change_pin: bool,
}

struct AppState {
    gateway: Gateway,
    desk: Mutex<Option<Desk>>,
    staff: Mutex<Vec<Staff>>,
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
    *lock(&state.desk) = Some(Desk { token: r.token, name, must_change_pin: r.must_change_pin });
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

fn main() {
    let gateway = Gateway::new(option_env!("MED_SYNC_BASE").unwrap_or(DEFAULT_BASE)).expect("MED sync address");
    tauri::Builder::default()
        .manage(AppState { gateway, desk: Mutex::new(None), staff: Mutex::new(Vec::new()) })
        .invoke_handler(tauri::generate_handler![status, pair, roster, sign_in, change_pin, sign_out])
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
