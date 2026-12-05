// MED desktop. Phase 1: the app is linked to a hospital with a one-time code and staff sign in with their name and code, through the
// hospital's sync gateway (med-sync, /api/sync/v1). Phase 2: an encrypted local database (med-store, SQLCipher) keeps what is recorded
// as append-only events, and a queue sends them when the hospital answers, without duplicates. No database credentials are kept here.
// Tokens and keys never reach the screens: the device token and the database key live in Windows Credential Manager, the code session
// only in memory, so closing the app signs the person out.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use med_store::{Counts, EventResult, OfflineCheck, Store};
use med_sync::{AccountStep, AccountTokens, Download, Gateway, Roster, Staff, SyncError, DEFAULT_BASE};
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
    /// The code session from the hospital; empty while signed in offline.
    token: String,
    user: String,
    name: String,
    must_change_pin: bool,
    /// Signed in without the internet: the code is held in memory only until the hospital can be reached, to open the real session
    /// then (so the person's records can be sent). Cleared at that moment, and on signing out.
    offline_pin: Option<String>,
}

impl Desk {
    fn online_token(&self) -> Option<String> {
        (!self.token.is_empty() && !self.must_change_pin).then(|| self.token.clone())
    }
}

/// The person's full MED account, for the administration sections (owner's decision, Dec 5): email, password and two-step code,
/// for the same person as the code session. Held in memory only; it ends on signing out, on closing the app, and after 30 minutes
/// without use.
struct Account {
    tokens: AccountTokens,
    name: String,
    /// Two-step verification passed (until then the tokens are good only for that step).
    ready: bool,
    used_at: i64,
}
const ACCOUNT_IDLE_MS: i64 = 30 * 60_000;

struct AppState {
    gateway: Gateway,
    account: Mutex<Option<Account>>,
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
    /// Signed in on this computer without the internet (records wait until the hospital answers).
    offline: bool,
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
    if let Ok(s) = &*lock(&state.store) {
        let _ = s.forget_people();
    }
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
        offline: desk.as_ref().is_some_and(|d| d.token.is_empty()),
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
    if e == SyncError::Ended || e == SyncError::Account || e == SyncError::OtherPerson {
        *lock(&state.account) = None;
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
    let r = match state.gateway.roster(&token).await {
        Ok(r) => r,
        // No internet: the people who signed in here with it lately may sign in without it.
        Err(SyncError::Offline) => return offline_roster(&app, &state),
        Err(e) => return Err(on_error(&app, &state, e)),
    };
    *lock(&state.staff) = r.staff.clone();
    // The hospital may have renamed itself or the device: keep the names shown offline up to date.
    if let (Ok(f), Ok(text)) = (info_file(&app), serde_json::to_string(&DeviceInfo { hospital: r.hospital.clone(), device: r.device.clone() })) {
        let _ = write_atomic(&f, &text);
    }
    Ok(r)
}

fn offline_roster(app: &tauri::AppHandle, state: &AppState) -> Result<Roster, SyncError> {
    let people = lock(&state.store).as_ref().map_err(|_| SyncError::Offline)?.offline_people(now_ms()).map_err(|_| SyncError::Failed)?;
    let staff: Vec<Staff> = people.into_iter().map(|(id, name)| Staff { id, name }).collect();
    if staff.is_empty() {
        return Err(SyncError::Offline);
    }
    *lock(&state.staff) = staff.clone();
    let info = device_info(app).unwrap_or_default();
    Ok(Roster { hospital: info.hospital, device: info.device, staff })
}

/// Remembers a person's own code for offline sign-in, after the hospital accepted it. A temporary code is never kept.
fn remember(state: &AppState, user: &str, name: &str, pin: &str) {
    if let Ok(s) = &*lock(&state.store) {
        let _ = s.remember_pin(user, name, pin, now_ms());
    }
}

#[tauri::command]
async fn sign_in(app: tauri::AppHandle, state: State<'_, AppState>, user: String, pin: String) -> Result<Status, SyncError> {
    let token = device_token().ok_or(SyncError::Device)?;
    let name = lock(&state.staff).iter().find(|s| s.id == user).map(|s| s.name.clone()).ok_or(SyncError::Wrong)?;
    match state.gateway.sign_in(&token, &user, &pin).await {
        Ok(r) => {
            if !r.must_change_pin {
                remember(&state, &user, &name, &pin);
            }
            *lock(&state.desk) = Some(Desk { token: r.token, user, name, must_change_pin: r.must_change_pin, offline_pin: None });
        }
        Err(SyncError::Offline) => {
            if !med_sync::valid_pin(&pin) {
                return Err(SyncError::Format);
            }
            let check = lock(&state.store).as_ref().map_err(|_| SyncError::Offline)?.check_pin(&user, &pin, now_ms()).map_err(|_| SyncError::Failed)?;
            match check {
                OfflineCheck::Ok { name } => {
                    *lock(&state.desk) = Some(Desk { token: String::new(), user, name, must_change_pin: false, offline_pin: Some(pin) });
                }
                OfflineCheck::Wrong { .. } => return Err(SyncError::Wrong),
                OfflineCheck::Locked { until_ms } => return Err(SyncError::Locked { until: med_store::iso_ms(until_ms) }),
                OfflineCheck::Unknown => return Err(SyncError::FirstOnline),
            }
        }
        Err(e) => return Err(on_error(&app, &state, e)),
    }
    *lock(&state.snapshot_at) = 0;
    Ok(status_of(&app, &state))
}

/// Signed in offline and the hospital answers again: open the real session with the code held since, so the records can go.
/// If the hospital refuses that code now (changed or reset meanwhile), the offline session ends and the code is forgotten here.
async fn go_online(app: &tauri::AppHandle, state: &AppState) {
    let Some((user, pin)) = lock(&state.desk).as_ref().and_then(|d| d.offline_pin.clone().map(|p| (d.user.clone(), p))) else { return };
    let Some(device) = device_token() else { return };
    match state.gateway.sign_in(&device, &user, &pin).await {
        Ok(r) => {
            if let Some(d) = lock(&state.desk).as_mut().filter(|d| d.user == user) {
                d.token = r.token;
                d.must_change_pin = r.must_change_pin;
                d.offline_pin = None;
            }
        }
        Err(SyncError::Wrong | SyncError::Locked { .. } | SyncError::NewPin) => {
            if let Ok(s) = &*lock(&state.store) {
                let _ = s.forget_pin(&user);
            }
            *lock(&state.desk) = None;
        }
        Err(SyncError::Device) => {
            on_error(app, state, SyncError::Device);
        }
        Err(_) => {}
    }
}

#[tauri::command]
async fn change_pin(app: tauri::AppHandle, state: State<'_, AppState>, pin: String) -> Result<Status, SyncError> {
    let token = lock(&state.desk).as_ref().map(|d| d.token.clone()).ok_or(SyncError::Ended)?;
    if token.is_empty() {
        return Err(SyncError::Offline);
    }
    state.gateway.change_pin(&token, &pin).await.map_err(|e| on_error(&app, &state, e))?;
    let who = lock(&state.desk).as_mut().map(|d| {
        d.must_change_pin = false;
        (d.user.clone(), d.name.clone())
    });
    if let Some((user, name)) = who {
        remember(&state, &user, &name, &pin);
    }
    Ok(status_of(&app, &state))
}

#[tauri::command]
async fn sign_out(app: tauri::AppHandle, state: State<'_, AppState>) -> Result<Status, SyncError> {
    let account = lock(&state.account).take();
    let desk_token = lock(&state.desk).as_ref().and_then(Desk::online_token);
    if let (Some(a), Some(d), Some(dev)) = (account, desk_token, device_token()) {
        let _ = state.gateway.account_sign_out(&dev, &d, &a.tokens.access_token).await;
    }
    let desk = lock(&state.desk).take();
    if let Some(d) = desk.filter(|d| !d.token.is_empty()) {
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
    let (desk, user) = {
        let d = lock(&state.desk);
        let d = d.as_ref().ok_or(SyncError::Ended)?;
        (d.online_token().ok_or(SyncError::Offline)?, d.user.clone())
    };
    loop {
        let batch = match &*lock(&state.store) {
            Ok(s) => s.pending(&user, SYNC_BATCH).map_err(|_| SyncError::Failed)?,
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
    let (desk, user) = {
        let d = lock(&state.desk);
        let d = d.as_ref().ok_or(SyncError::Ended)?;
        (d.online_token().ok_or(SyncError::Offline)?, d.user.clone())
    };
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

/// The signed-in person's live session for an online section. Signed in offline (or before choosing a new code) there is none:
/// online sections answer `offline` then, and nothing is queued for them.
fn online_tokens(state: &AppState) -> Result<(String, String), SyncError> {
    let desk = lock(&state.desk).as_ref().map(|d| d.online_token()).ok_or(SyncError::Ended)?.ok_or(SyncError::Offline)?;
    Ok((device_token().ok_or(SyncError::Device)?, desk))
}

/// The full account's access token for an administration call: signed in, two-step done, used within 30 minutes; refreshed first
/// when it ends within a minute. Anything else is `Account`, and the screens ask to sign in with the account again.
async fn account_token(app: &tauri::AppHandle, state: &AppState, device: &str, desk: &str) -> Result<String, SyncError> {
    let now = now_ms();
    let (tokens, idle) = {
        let a = lock(&state.account);
        let a = a.as_ref().filter(|a| a.ready).ok_or(SyncError::Account)?;
        (a.tokens.clone(), now - a.used_at > ACCOUNT_IDLE_MS)
    };
    if idle {
        *lock(&state.account) = None;
        let _ = state.gateway.account_sign_out(device, desk, &tokens.access_token).await;
        return Err(SyncError::Account);
    }
    let tokens = if tokens.expires_at - now < 60_000 {
        let body = serde_json::json!({ "op": "refresh", "refresh": tokens.refresh_token });
        match state.gateway.account(device, desk, &body, None).await.map_err(|e| on_error(app, state, e))? {
            AccountStep::Ready { tokens, .. } => tokens,
            _ => { *lock(&state.account) = None; return Err(SyncError::Account); }
        }
    } else { tokens };
    if let Some(a) = lock(&state.account).as_mut() {
        a.tokens = tokens.clone();
        a.used_at = now;
    }
    Ok(tokens.access_token)
}

/// What the screens may know about the full account: whether it is ready, and the name. Never a token.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AccountView {
    step: &'static str,
    name: Option<String>,
}

fn account_view(state: &AppState) -> AccountView {
    let a = lock(&state.account);
    match a.as_ref() {
        Some(a) if a.ready && now_ms() - a.used_at <= ACCOUNT_IDLE_MS => AccountView { step: "ok", name: Some(a.name.clone()) },
        Some(a) if !a.ready => AccountView { step: "challenge", name: None },
        _ => AccountView { step: "none", name: None },
    }
}

fn keep_step(state: &AppState, step: AccountStep) -> AccountView {
    let now = now_ms();
    match step {
        AccountStep::Ready { tokens, name } => { *lock(&state.account) = Some(Account { tokens, name, ready: true, used_at: now }); }
        AccountStep::Challenge { tokens } => { *lock(&state.account) = Some(Account { tokens, name: String::new(), ready: false, used_at: now }); }
        AccountStep::Enroll => { *lock(&state.account) = None; return AccountView { step: "enroll", name: None }; }
    }
    account_view(state)
}

#[tauri::command]
fn account_status(state: State<'_, AppState>) -> AccountView {
    account_view(&state)
}

/// Step 1: email and password, for the same person as the code session of this computer.
#[tauri::command]
async fn account_sign_in(app: tauri::AppHandle, state: State<'_, AppState>, email: String, password: String) -> Result<AccountView, SyncError> {
    let (device, desk) = online_tokens(&state)?;
    *lock(&state.account) = None;
    let body = serde_json::json!({ "op": "signin", "email": email, "password": password });
    let step = state.gateway.account(&device, &desk, &body, None).await.map_err(|e| on_error(&app, &state, e))?;
    Ok(keep_step(&state, step))
}

/// Step 2: the six-digit code from the authenticator app.
#[tauri::command]
async fn account_verify(app: tauri::AppHandle, state: State<'_, AppState>, code: String) -> Result<AccountView, SyncError> {
    let (device, desk) = online_tokens(&state)?;
    let pending = lock(&state.account).as_ref().filter(|a| !a.ready).map(|a| a.tokens.access_token.clone()).ok_or(SyncError::Account)?;
    let body = serde_json::json!({ "op": "verify", "code": code });
    match state.gateway.account(&device, &desk, &body, Some(&pending)).await {
        Ok(step) => Ok(keep_step(&state, step)),
        // A wrong code keeps the password step, so the person types the code again.
        Err(SyncError::Code) => Err(SyncError::Code),
        Err(e) => Err(on_error(&app, &state, e)),
    }
}

/// Ends the full account (the code session stays).
#[tauri::command]
async fn account_sign_out(state: State<'_, AppState>) -> Result<AccountView, SyncError> {
    let a = lock(&state.account).take();
    if let (Some(a), Ok((device, desk))) = (a, online_tokens(&state)) {
        let _ = state.gateway.account_sign_out(&device, &desk, &a.tokens.access_token).await;
    }
    Ok(account_view(&state))
}

/// Reads an online section (billing, claims, administration…) live from the hospital, as the signed-in person. With `full`, as the
/// person's full account (administration sections).
#[tauri::command]
async fn online_read(app: tauri::AppHandle, state: State<'_, AppState>, section: String, query: std::collections::BTreeMap<String, String>, full: Option<bool>) -> Result<serde_json::Value, SyncError> {
    let (device, desk) = online_tokens(&state)?;
    let account = if full == Some(true) { Some(account_token(&app, &state, &device, &desk).await?) } else { None };
    let q: Vec<(String, String)> = query.into_iter().collect();
    state.gateway.online_read(&device, &desk, &section, &q, account.as_deref()).await.map_err(|e| on_error(&app, &state, e))
}

/// A write in an online section, checked by the hospital at that moment exactly as on the website. Never kept for later.
#[tauri::command]
async fn online_write(app: tauri::AppHandle, state: State<'_, AppState>, section: String, body: serde_json::Value, full: Option<bool>) -> Result<serde_json::Value, SyncError> {
    let (device, desk) = online_tokens(&state)?;
    let account = if full == Some(true) { Some(account_token(&app, &state, &device, &desk).await?) } else { None };
    state.gateway.online_write(&device, &desk, &section, &body, account.as_deref()).await.map_err(|e| on_error(&app, &state, e))
}

/// A free name in the Downloads folder for a file the hospital names "med-backup-YYYY-MM-DD.medbak" (never overwrites a file).
fn free_name(dir: &Path, day: &str) -> PathBuf {
    let day = if day.len() == 10 && day.bytes().all(|b| b.is_ascii_digit() || b == b'-') { day } else { "copy" };
    (1..1000).map(|n| dir.join(if n == 1 { format!("med-backup-{day}.medbak") } else { format!("med-backup-{day}-{n}.medbak") }))
        .find(|p| !p.exists()).unwrap_or_else(|| dir.join(format!("med-backup-{day}-{}.medbak", std::process::id())))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Saved { status: &'static str, path: Option<String>, bytes: Option<u64>, answer: Option<serde_json::Value> }

/// Downloads the hospital's encrypted backup with the person's full account, straight into their Downloads folder. The password
/// goes to the hospital once to encrypt the file and is not kept here; the file opens only with it, with the website's opening tool.
#[tauri::command]
async fn backup_download(app: tauri::AppHandle, state: State<'_, AppState>, password: String, again: String, day: String) -> Result<Saved, SyncError> {
    let (device, desk) = online_tokens(&state)?;
    let account = account_token(&app, &state, &device, &desk).await?;
    let dir = app.path().download_dir().map_err(|_| SyncError::Disk)?;
    let path = free_name(&dir, &day);
    let body = serde_json::json!({ "password": password, "again": again, "locale": "ar" });
    match state.gateway.online_download(&device, &desk, "backup", &body, Some(&account), &path, b"MEDBAK").await {
        Ok(Download::Saved { bytes }) => Ok(Saved { status: "ok", path: Some(path.to_string_lossy().into_owned()), bytes: Some(bytes), answer: None }),
        Ok(Download::Answer(v)) => Ok(Saved { status: "error", path: None, bytes: None, answer: Some(v) }),
        Err(e) => Err(on_error(&app, &state, e)),
    }
}

fn main() {
    let gateway = Gateway::new(option_env!("MED_SYNC_BASE").unwrap_or(DEFAULT_BASE)).expect("MED sync address");
    tauri::Builder::default()
        .manage(AppState {
            gateway,
            account: Mutex::new(None),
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
                    go_online(&handle, &state).await;
                    let _ = sync_round(&handle, &state).await;
                    if now_ms() - *lock(&state.snapshot_at) >= SNAPSHOT_EVERY_MS {
                        let _ = refresh_snapshot(&handle, &state).await;
                    }
                }
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![status, pair, roster, sign_in, change_pin, sign_out, queue_status, record_event, sync_now, patients, refresh_patients, online_read, online_write,
            backup_download, account_status, account_sign_in, account_verify, account_sign_out])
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
