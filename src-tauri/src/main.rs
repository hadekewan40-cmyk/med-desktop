// MED desktop. Phase 1: the app is linked to a hospital with a one-time code and staff sign in with their name and code, through the
// hospital's sync gateway (med-sync, /api/sync/v1). Phase 2: an encrypted local database (med-store, SQLCipher) keeps what is recorded
// as append-only events, and a queue sends them when the hospital answers, without duplicates. No database credentials are kept here.
// Tokens and keys never reach the screens: the device token and the database key live in Windows Credential Manager, the code session
// only in memory, so closing the app signs the person out.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use med_store::{Counts, EventResult, OfflineCheck, Store};
use med_sync::{AccountStep, AccountTokens, Download, Gateway, RoleOption, Roster, StartHospital, StartPerson, StartStep, Staff, SyncError, DEFAULT_BASE};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::{Manager, State};

mod lan_sync;
mod site;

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
    /// Signed in without the internet: the code (or, with the MED account, the password) is held in memory only until the hospital
    /// can be reached, to open the real session then (so the person's records can be sent). Cleared at that moment, and on signing out.
    offline_pin: Option<String>,
    /// Signed in with the MED account itself (email, password, two-step code), like on the website: the account's token is the
    /// credential (`AppState.account`, primary) and `email` names it. False for a name-and-code session.
    by_account: bool,
    email: Option<String>,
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
    /// The account IS the sign-in of this app (not an addition to a code session): no 30-minute limit, it lasts until signing out
    /// or closing the app, like a website session without "keep me signed in".
    primary: bool,
}
const ACCOUNT_IDLE_MS: i64 = 30 * 60_000;

/// An account sign-in on its way in: after the password (two-step code owed) or before this computer is linked. Memory only.
struct Pending {
    tokens: AccountTokens,
    ready: bool,
    email: String,
    /// Kept only until the person is in, to remember a hash of it for offline sign-in; then dropped.
    password: String,
    person: Option<StartPerson>,
}

struct AppState {
    gateway: Gateway,
    pending: Mutex<Option<Pending>>,
    account: Mutex<Option<Account>>,
    desk: Mutex<Option<Desk>>,
    staff: Mutex<Vec<Staff>>,
    /// The encrypted local database; `None` with a reason when it could not be opened (the file is never replaced).
    store: Mutex<Result<Store, String>>,
    /// One sending round at a time.
    syncing: tokio::sync::Mutex<()>,
    /// When the downtime copy was last fetched in this run (0: not yet).
    snapshot_at: Mutex<i64>,
    /// Phase 4: the hospital's LAN keys and the computers found on its network.
    lan: Mutex<lan_sync::Lan>,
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
    /// Signed in with the MED account (email and password), not a name and code.
    account: bool,
    /// Signed in offline with the account and the hospital answers again: the two-step code is needed to send the records.
    needs_code: bool,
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
        let _ = s.forget_numbers();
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
        offline: desk.as_ref().is_some_and(|d| d.offline_pin.is_some()),
        account: desk.as_ref().is_some_and(|d| d.by_account),
        needs_code: desk.as_ref().is_some_and(|d| d.by_account && d.offline_pin.is_some()) && lock(&state.pending).as_ref().is_some_and(|p| !p.ready),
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
    // Signed in with the account itself: without it nobody is signed in.
    if e == SyncError::Account && lock(&state.desk).as_ref().is_some_and(|d| d.by_account && d.offline_pin.is_none()) {
        *lock(&state.desk) = None;
    }
    e
}

/// The plan prices for the welcome page; the page keeps the last answer for when there is no internet.
#[tauri::command]
async fn public_prices(state: State<'_, AppState>) -> Result<serde_json::Value, SyncError> {
    state.gateway.prices().await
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
        Err(SyncError::Offline | SyncError::Network { .. }) => return offline_roster(&app, &state),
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
            *lock(&state.desk) = Some(Desk { token: r.token, user, name, must_change_pin: r.must_change_pin, offline_pin: None, by_account: false, email: None });
        }
        Err(SyncError::Offline | SyncError::Network { .. }) => {
            if !med_sync::valid_pin(&pin) {
                return Err(SyncError::Format);
            }
            let check = lock(&state.store).as_ref().map_err(|_| SyncError::Offline)?.check_pin(&user, &pin, now_ms()).map_err(|_| SyncError::Failed)?;
            match check {
                OfflineCheck::Ok { name } => {
                    *lock(&state.desk) = Some(Desk { token: String::new(), user, name, must_change_pin: false, offline_pin: Some(pin), by_account: false, email: None });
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
    let by_account = lock(&state.desk).as_ref().is_some_and(|d| d.by_account);
    if by_account {
        return account_online(app, state).await;
    }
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
    let pending = lock(&state.pending).take();
    if let Some(p) = pending {
        let _ = state.gateway.start_sign_out(&p.tokens.access_token).await;
    }
    let by_account = lock(&state.desk).as_ref().is_some_and(|d| d.by_account);
    if by_account {
        *lock(&state.desk) = None;
        let account = lock(&state.account).take();
        if let Some(a) = account {
            let _ = state.gateway.start_sign_out(&a.tokens.access_token).await;
        }
        return Ok(status_of(&app, &state));
    }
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

#[derive(Serialize)]
struct Recorded {
    id: String,
    /// The real file number or receipt number set aside for this computer, when one was free (else the hospital gives it on sending).
    number: Option<i64>,
}

/// Records a new patient or a payment with the next number set aside for this computer (migration 8400), so the file number or the
/// receipt handed out now is already the real one.
#[tauri::command]
fn record_numbered(state: State<'_, AppState>, kind: String, subject: String, mut payload: serde_json::Value) -> Result<Recorded, SyncError> {
    let name = match kind.as_str() { "patient_register" => "mrn", "payment" => "receipt", _ => return Err(SyncError::Format) };
    let person = lock(&state.desk).as_ref().map(|d| d.user.clone()).ok_or(SyncError::Ended)?;
    let mut store = lock(&state.store);
    let s = store.as_mut().map_err(|_| SyncError::Failed)?;
    let taken = s.take_number(name).map_err(|_| SyncError::Failed)?;
    if let (Some(t), Some(obj)) = (&taken, payload.as_object_mut()) {
        obj.insert("number".into(), serde_json::json!({ "block": t.block, "n": t.n }));
    }
    let id = s.record(&kind, &subject, &payload, &person, now_ms()).map_err(|_| SyncError::Format)?;
    Ok(Recorded { id, number: taken.map(|t| t.n) })
}

/// One sending round: the oldest waiting events go to the gateway, and its answers are written back in one transaction.
async fn sync_round(app: &tauri::AppHandle, state: &AppState) -> Result<(), SyncError> {
    let _one = state.syncing.lock().await;
    let (device, desk) = creds(app, state).await?;
    let user = lock(&state.desk).as_ref().map(|d| d.user.clone()).ok_or(SyncError::Ended)?;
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
    let (device, desk) = creds(app, state).await?;
    let user = lock(&state.desk).as_ref().map(|d| d.user.clone()).ok_or(SyncError::Ended)?;
    let numbers = lock(&state.store).as_ref().ok().and_then(|s| s.numbers_header().ok()).unwrap_or_default();
    let answer = state.gateway.snapshot(&device, &desk, &numbers).await.map_err(|e| on_error(app, state, e))?;
    let (snap, keys) = (answer.snapshot, answer.lan);
    if snap.pointer("/user/id").and_then(serde_json::Value::as_str) != Some(user.as_str()) {
        return Err(SyncError::Failed);
    }
    let store = lock(&state.store);
    let s = store.as_ref().map_err(|_| SyncError::Failed)?;
    s.save_snapshot(&user, &snap, now_ms()).map_err(|_| SyncError::Failed)?;
    for (name, b) in &answer.numbers {
        let _ = s.add_number_block(name, &b.block, b.first, b.last, now_ms());
    }
    drop(store);
    lan_sync::save_keys(state, keys);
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

/// The signed-in person's live credential for the gateway: the code session, or the MED account's access token (refreshed first when
/// it ends within a minute). Signed in offline (or before choosing a new code) there is none: online sections answer `offline` then,
/// and nothing is queued for them.
async fn creds(app: &tauri::AppHandle, state: &AppState) -> Result<(String, String), SyncError> {
    let (by_account, offline, token) = {
        let d = lock(&state.desk);
        let d = d.as_ref().ok_or(SyncError::Ended)?;
        (d.by_account, d.offline_pin.is_some(), d.online_token())
    };
    let device = device_token().ok_or(SyncError::Device)?;
    if offline {
        return Err(SyncError::Offline);
    }
    if !by_account {
        return Ok((device, token.ok_or(SyncError::Offline)?));
    }
    let tokens = lock(&state.account).as_ref().filter(|a| a.ready && a.primary).map(|a| a.tokens.clone()).ok_or(SyncError::Account)?;
    if tokens.expires_at - now_ms() >= 60_000 {
        return Ok((device, tokens.access_token));
    }
    let body = serde_json::json!({ "op": "refresh", "refresh": tokens.refresh_token });
    match state.gateway.start(Some(&device), &body, None).await.map_err(|e| on_error(app, state, e))? {
        StartStep::Ready { tokens, .. } => {
            if let Some(a) = lock(&state.account).as_mut() {
                a.tokens = tokens.clone();
                a.used_at = now_ms();
            }
            Ok((device, tokens.access_token))
        }
        _ => Err(on_error(app, state, SyncError::Account)),
    }
}

/// The credential, and for an administration call (`full`) in a code session also the full account's token. Signed in with the
/// account itself, the credential already is the account.
async fn creds_for(app: &tauri::AppHandle, state: &AppState, full: bool) -> Result<(String, String, Option<String>), SyncError> {
    let (device, cred) = creds(app, state).await?;
    let by_account = lock(&state.desk).as_ref().is_some_and(|d| d.by_account);
    let account = if full && !by_account { Some(account_token(app, state, &device, &cred).await?) } else { None };
    Ok((device, cred, account))
}

/// The code session alone (adding the full account to it needs one).
fn desk_tokens(state: &AppState) -> Result<(String, String), SyncError> {
    let desk = lock(&state.desk).as_ref().filter(|d| !d.by_account).map(|d| d.online_token()).ok_or(SyncError::Ended)?.ok_or(SyncError::Offline)?;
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
        Some(a) if a.ready && (a.primary || now_ms() - a.used_at <= ACCOUNT_IDLE_MS) => AccountView { step: "ok", name: Some(a.name.clone()) },
        Some(a) if !a.ready => AccountView { step: "challenge", name: None },
        _ => AccountView { step: "none", name: None },
    }
}

fn keep_step(state: &AppState, step: AccountStep) -> AccountView {
    let now = now_ms();
    match step {
        AccountStep::Ready { tokens, name } => { *lock(&state.account) = Some(Account { tokens, name, ready: true, used_at: now, primary: false }); }
        AccountStep::Challenge { tokens } => { *lock(&state.account) = Some(Account { tokens, name: String::new(), ready: false, used_at: now, primary: false }); }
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
    let (device, desk) = desk_tokens(&state)?;
    *lock(&state.account) = None;
    let body = serde_json::json!({ "op": "signin", "email": email, "password": password });
    let step = state.gateway.account(&device, &desk, &body, None).await.map_err(|e| on_error(&app, &state, e))?;
    Ok(keep_step(&state, step))
}

/// Step 2: the six-digit code from the authenticator app.
#[tauri::command]
async fn account_verify(app: tauri::AppHandle, state: State<'_, AppState>, code: String) -> Result<AccountView, SyncError> {
    let (device, desk) = desk_tokens(&state)?;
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
    let primary = lock(&state.account).as_ref().is_some_and(|a| a.primary);
    if primary {
        return Ok(account_view(&state));
    }
    let a = lock(&state.account).take();
    if let (Some(a), Ok((device, desk))) = (a, desk_tokens(&state)) {
        let _ = state.gateway.account_sign_out(&device, &desk, &a.tokens.access_token).await;
    }
    Ok(account_view(&state))
}

// ---------------------------------------------------------------- the app's own sign-in with the MED account (like the website)

/// What the sign-in screens may know after a step. Never a token.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct StartView {
    /// challenge (two-step code owed) | enroll (set up two-step on the website first) | link (choose how to link this computer) |
    /// other_hospital (this computer is linked to a hospital the person does not work in) | in (signed in: see `status`)
    step: &'static str,
    name: Option<String>,
    hospitals: Vec<StartHospital>,
    status: Option<Status>,
}

fn view(step: &'static str) -> StartView {
    StartView { step, name: None, hospitals: Vec::new(), status: None }
}

/// The person is in: the account becomes this app's sign-in, a hash of the password is kept for offline sign-in (72 hours), and the
/// password itself is dropped.
fn enter(app: &tauri::AppHandle, state: &AppState, p: Pending, person: StartPerson) -> StartView {
    if let Ok(s) = &*lock(&state.store) {
        let _ = s.remember_account(&p.email, &person.user, &person.name, &p.password, now_ms());
    }
    *lock(&state.account) = Some(Account { tokens: p.tokens, name: person.name.clone(), ready: true, used_at: now_ms(), primary: true });
    *lock(&state.desk) = Some(Desk { token: String::new(), user: person.user, name: person.name, must_change_pin: false, offline_pin: None, by_account: true, email: (!p.password.is_empty()).then_some(p.email) });
    *lock(&state.snapshot_at) = 0;
    StartView { status: Some(status_of(app, state)), ..view("in") }
}

/// After the password (and the two-step code when owed): in at once on a computer linked to one of the person's hospitals, else
/// the choice of how to link it.
fn after_ready(app: &tauri::AppHandle, state: &AppState, mut p: Pending, tokens: AccountTokens, person: StartPerson) -> StartView {
    p.tokens = tokens;
    p.ready = true;
    if device_token().is_some() {
        match person.device_member {
            Some(true) => return enter(app, state, p, person),
            Some(false) => {
                p.person = Some(person);
                *lock(&state.pending) = Some(p);
                return view("other_hospital");
            }
            // Linked here but the hospital no longer knows the device: the link is over.
            None => forget_device(app, state),
        }
    }
    let v = StartView { name: Some(person.name.clone()), hospitals: person.hospitals.clone(), ..view("link") };
    p.person = Some(person);
    *lock(&state.pending) = Some(p);
    v
}

fn take_step(app: &tauri::AppHandle, state: &AppState, p: Pending, step: StartStep) -> StartView {
    match step {
        StartStep::Ready { tokens, person } => after_ready(app, state, p, tokens, person),
        StartStep::Challenge { tokens } => {
            *lock(&state.pending) = Some(Pending { tokens, ready: false, ..p });
            view("challenge")
        }
        StartStep::Enroll => {
            *lock(&state.pending) = None;
            view("enroll")
        }
    }
}

/// Step 1: email and password. Without the internet, a person who signed in here with the internet in the last 3 days gets in on
/// this computer (records wait until the hospital answers, and then the two-step code is asked again).
#[tauri::command]
async fn start_sign_in(app: tauri::AppHandle, state: State<'_, AppState>, email: String, password: String) -> Result<StartView, SyncError> {
    let old = lock(&state.pending).take();
    if let Some(old) = old {
        let _ = state.gateway.start_sign_out(&old.tokens.access_token).await;
    }
    let email = email.trim().to_string();
    if email.is_empty() || email.len() > 320 || password.is_empty() || password.len() > 1024 {
        return Err(SyncError::Format);
    }
    let device = device_token();
    let body = serde_json::json!({ "op": "signin", "email": email, "password": password });
    match state.gateway.start(device.as_deref(), &body, None).await {
        Ok(step) => {
            let tokens = AccountTokens { access_token: String::new(), refresh_token: String::new(), expires_at: 0 };
            Ok(take_step(&app, &state, Pending { tokens, ready: false, email, password, person: None }, step))
        }
        Err(SyncError::Offline | SyncError::Network { .. }) if device.is_some() => {
            let check = lock(&state.store).as_ref().map_err(|_| SyncError::Offline)?.check_account(&email, &password, now_ms()).map_err(|_| SyncError::Failed)?;
            match check {
                (med_store::OfflineCheck::Ok { name }, Some(user)) => {
                    *lock(&state.desk) = Some(Desk { token: String::new(), user, name, must_change_pin: false, offline_pin: Some(password), by_account: true, email: Some(email) });
                    Ok(StartView { status: Some(status_of(&app, &state)), ..view("in") })
                }
                (med_store::OfflineCheck::Locked { until_ms }, _) => Err(SyncError::Locked { until: med_store::iso_ms(until_ms) }),
                (med_store::OfflineCheck::Wrong { .. }, _) => Err(SyncError::WrongPassword),
                _ => Err(SyncError::FirstOnline),
            }
        }
        Err(SyncError::WrongPassword) => {
            if let Ok(s) = &*lock(&state.store) {
                let _ = s.forget_account(&email);
            }
            Err(SyncError::WrongPassword)
        }
        Err(e) => Err(on_error(&app, &state, e)),
    }
}

/// Step 2: the six-digit code from the authenticator app (also after an offline sign-in, once the hospital answers again).
#[tauri::command]
async fn start_verify(app: tauri::AppHandle, state: State<'_, AppState>, code: String) -> Result<StartView, SyncError> {
    let p = lock(&state.pending).take().filter(|p| !p.ready).ok_or(SyncError::Account)?;
    let body = serde_json::json!({ "op": "verify", "code": code });
    let token = p.tokens.access_token.clone();
    match state.gateway.start(device_token().as_deref(), &body, Some(&token)).await {
        Ok(step) => Ok(take_step(&app, &state, p, step)),
        // A wrong code keeps the password step, so the person types the code again.
        Err(e @ (SyncError::Code | SyncError::Throttled | SyncError::Offline | SyncError::Network { .. })) => {
            *lock(&state.pending) = Some(p);
            Err(e)
        }
        Err(e) => Err(on_error(&app, &state, e)),
    }
}

fn ready_pending(state: &AppState) -> Result<String, SyncError> {
    lock(&state.pending).as_ref().filter(|p| p.ready).map(|p| p.tokens.access_token.clone()).ok_or(SyncError::Account)
}

/// The roles a link of this computer may take in a hospital (the hospital account only).
#[tauri::command]
async fn start_roles(state: State<'_, AppState>, org: String) -> Result<Vec<RoleOption>, SyncError> {
    let token = ready_pending(&state)?;
    state.gateway.start_roles(&token, &org).await
}

/// Links this computer with the account itself, then signs the person in. One shift (12 hours) or one year (a fixed computer).
#[tauri::command]
async fn start_link(app: tauri::AppHandle, state: State<'_, AppState>, org: String, role: String, hours: u32) -> Result<StartView, SyncError> {
    let token = ready_pending(&state)?;
    let paired = state.gateway.start_link(&token, &org, &role, hours).await?;
    forget_device(&app, &state);
    device_entry()?.set_password(&paired.token).map_err(|_| SyncError::Failed)?;
    let text = serde_json::to_string(&DeviceInfo { hospital: paired.hospital, device: paired.device }).map_err(|_| SyncError::Failed)?;
    write_atomic(&info_file(&app)?, &text).map_err(|_| SyncError::Failed)?;
    let mut p = lock(&state.pending).take().ok_or(SyncError::Account)?;
    let person = p.person.take().ok_or(SyncError::Account)?;
    Ok(enter(&app, &state, p, person))
}

fn no_tokens() -> AccountTokens {
    AccountTokens { access_token: String::new(), refresh_token: String::new(), expires_at: 0 }
}

/// A step that has no password behind it (SMS code, Google): nothing is remembered for offline sign-in.
fn take_passwordless(app: &tauri::AppHandle, state: &AppState, step: StartStep) -> StartView {
    let email = match &step { StartStep::Ready { person, .. } => person.email.clone().unwrap_or_default(), _ => String::new() };
    take_step(app, state, Pending { tokens: no_tokens(), ready: false, email, password: String::new(), person: None }, step)
}

#[derive(Serialize)]
struct PhoneSent { phone: String }

/// Sign-in by phone, step 1: a one-time code by SMS to a number that already belongs to an account. `country` is a two-letter code.
#[tauri::command]
async fn start_phone_send(state: State<'_, AppState>, phone: String, country: String) -> Result<PhoneSent, SyncError> {
    Ok(PhoneSent { phone: state.gateway.phone_send(&phone, &country).await? })
}

/// Sign-in by phone, step 2: the SMS code; then the two-step code when the account has it, as with a password.
#[tauri::command]
async fn start_phone_verify(app: tauri::AppHandle, state: State<'_, AppState>, phone: String, code: String) -> Result<StartView, SyncError> {
    let old = lock(&state.pending).take();
    if let Some(old) = old {
        let _ = state.gateway.start_sign_out(&old.tokens.access_token).await;
    }
    let body = serde_json::json!({ "op": "phone_verify", "phone": phone, "code": code });
    let step = state.gateway.start(device_token().as_deref(), &body, None).await.map_err(|e| on_error(&app, &state, e))?;
    Ok(take_passwordless(&app, &state, step))
}

/// "Continue with Google": opens the hospital's Google sign-in in the person's own browser and waits (5 minutes at most) for the
/// answer on a listener of this computer only (127.0.0.1). The PKCE verifier never leaves the app, so the code is useless elsewhere.
#[tauri::command]
async fn start_google(app: tauri::AppHandle, state: State<'_, AppState>) -> Result<StartView, SyncError> {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.map_err(|_| SyncError::Failed)?;
    let port = listener.local_addr().map_err(|_| SyncError::Failed)?.port();
    let (verifier, challenge) = med_sync::pkce()?;
    let st = med_sync::new_state()?;
    open::that_detached(state.gateway.google_url(port, &st, &challenge)).map_err(|_| SyncError::Failed)?;
    let code = med_sync::google_answer(listener, &st, std::time::Duration::from_secs(300)).await?;
    let old = lock(&state.pending).take();
    if let Some(old) = old {
        let _ = state.gateway.start_sign_out(&old.tokens.access_token).await;
    }
    let body = serde_json::json!({ "op": "google", "code": code, "verifier": verifier });
    let step = state.gateway.start(device_token().as_deref(), &body, None).await.map_err(|e| on_error(&app, &state, e))?;
    Ok(take_passwordless(&app, &state, step))
}

/// Leaves the sign-in half way (back to the welcome screen).
#[tauri::command]
async fn start_cancel(app: tauri::AppHandle, state: State<'_, AppState>) -> Result<Status, SyncError> {
    let pending = lock(&state.pending).take();
    if let Some(p) = pending {
        let _ = state.gateway.start_sign_out(&p.tokens.access_token).await;
    }
    Ok(status_of(&app, &state))
}

/// Signed in offline with the account and the hospital answers again: sign in for real with the password held since. If two-step
/// verification is on, the code is owed (the screens ask for it: status.needsCode); a refused password ends the offline session.
async fn account_online(app: &tauri::AppHandle, state: &AppState) {
    let Some((email, password)) = lock(&state.desk).as_ref().filter(|d| d.by_account).and_then(|d| Some((d.email.clone()?, d.offline_pin.clone()?))) else { return };
    let waiting = lock(&state.pending).is_some();
    if waiting {
        return;
    }
    let Some(device) = device_token() else { return };
    let body = serde_json::json!({ "op": "signin", "email": email, "password": password });
    let tokens = AccountTokens { access_token: String::new(), refresh_token: String::new(), expires_at: 0 };
    let p = Pending { tokens, ready: false, email: email.clone(), password, person: None };
    match state.gateway.start(Some(&device), &body, None).await {
        Ok(StartStep::Ready { tokens, person }) if person.device_member == Some(true) => { enter(app, state, Pending { tokens, ready: true, ..p }, person); }
        Ok(StartStep::Challenge { tokens }) => { *lock(&state.pending) = Some(Pending { tokens, ..p }); }
        Ok(_) | Err(SyncError::WrongPassword | SyncError::Account | SyncError::NoAccess) => {
            if let Ok(s) = &*lock(&state.store) {
                let _ = s.forget_account(&email);
            }
            *lock(&state.desk) = None;
        }
        Err(SyncError::Device) => { on_error(app, state, SyncError::Device); }
        Err(_) => {}
    }
}

/// Reads an online section (billing, claims, administration…) live from the hospital, as the signed-in person. With `full`, as the
/// person's full account (administration sections).
#[tauri::command]
async fn online_read(app: tauri::AppHandle, state: State<'_, AppState>, section: String, query: std::collections::BTreeMap<String, String>, full: Option<bool>) -> Result<serde_json::Value, SyncError> {
    let (device, desk, account) = creds_for(&app, &state, full == Some(true)).await?;
    let q: Vec<(String, String)> = query.into_iter().collect();
    state.gateway.online_read(&device, &desk, &section, &q, account.as_deref()).await.map_err(|e| on_error(&app, &state, e))
}

/// A write in an online section, checked by the hospital at that moment exactly as on the website. Never kept for later.
#[tauri::command]
async fn online_write(app: tauri::AppHandle, state: State<'_, AppState>, section: String, body: serde_json::Value, full: Option<bool>) -> Result<serde_json::Value, SyncError> {
    let (device, desk, account) = creds_for(&app, &state, full == Some(true)).await?;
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
    let (device, desk, account) = creds_for(&app, &state, true).await?;
    let dir = app.path().download_dir().map_err(|_| SyncError::Disk)?;
    let path = free_name(&dir, &day);
    let body = serde_json::json!({ "password": password, "again": again, "locale": "ar" });
    match state.gateway.online_download(&device, &desk, "backup", &body, account.as_deref(), &path, b"MEDBAK").await {
        Ok(Download::Saved { bytes }) => Ok(Saved { status: "ok", path: Some(path.to_string_lossy().into_owned()), bytes: Some(bytes), answer: None }),
        Ok(Download::Answer(v)) => Ok(Saved { status: "error", path: None, bytes: None, answer: Some(v) }),
        Err(e) => Err(on_error(&app, &state, e)),
    }
}

/// Saves an empty import template (Excel or CSV) in the Downloads folder, as "med-<kind>-ar.xlsx" (or -2, -3... if the name is taken).
/// The file holds column names and a made-up example only; it is checked by its first bytes before it is kept.
#[tauri::command]
async fn import_template(app: tauri::AppHandle, state: State<'_, AppState>, kind: String, fmt: String) -> Result<Saved, SyncError> {
    const KINDS: [&str; 5] = ["patients", "medications", "lab_tests", "prices", "staff"];
    if !KINDS.contains(&kind.as_str()) || (fmt != "xlsx" && fmt != "csv") {
        return Err(SyncError::Format);
    }
    let (device, desk) = creds(&app, &state).await?;
    let dir = app.path().download_dir().map_err(|_| SyncError::Disk)?;
    let base = format!("med-{}-ar", kind.replace('_', "-"));
    let path = (1..1000).map(|n| dir.join(if n == 1 { format!("{base}.{fmt}") } else { format!("{base}-{n}.{fmt}") }))
        .find(|p| !p.exists()).unwrap_or_else(|| dir.join(format!("{base}-{}.{fmt}", std::process::id())));
    let magic: &[u8] = if fmt == "xlsx" { b"PK\x03\x04" } else { b"\xEF\xBB\xBF" };
    let body = serde_json::json!({ "kind": kind, "fmt": fmt });
    match state.gateway.online_download(&device, &desk, "importtemplate", &body, None, &path, magic).await {
        Ok(Download::Saved { bytes }) => Ok(Saved { status: "ok", path: Some(path.to_string_lossy().into_owned()), bytes: Some(bytes), answer: None }),
        Ok(Download::Answer(v)) => Ok(Saved { status: "error", path: None, bytes: None, answer: Some(v) }),
        Err(e) => Err(on_error(&app, &state, e)),
    }
}

/// Saves one licence document (PDF or image) in the Downloads folder with the person's full account, as "med-document-<id>.<ext>".
/// The hospital checks the permission and records the opening; the file is kept only if its first bytes match the expected type.
#[tauri::command]
async fn licence_document(app: tauri::AppHandle, state: State<'_, AppState>, id: String, mime: String) -> Result<Saved, SyncError> {
    let uuid = id.len() == 36 && id.bytes().enumerate().all(|(i, b)| if [8, 13, 18, 23].contains(&i) { b == b'-' } else { b.is_ascii_hexdigit() });
    let (ext, magic): (&str, &[u8]) = match mime.as_str() {
        "application/pdf" => ("pdf", b"%PDF"),
        "image/png" => ("png", b"\x89PNG"),
        "image/jpeg" => ("jpg", b"\xFF\xD8\xFF"),
        "image/webp" => ("webp", b"RIFF"),
        _ => return Err(SyncError::Format),
    };
    if !uuid {
        return Err(SyncError::Format);
    }
    let (device, desk, account) = creds_for(&app, &state, true).await?;
    let dir = app.path().download_dir().map_err(|_| SyncError::Disk)?;
    let base = format!("med-document-{}", &id[..8]);
    let path = (1..1000).map(|n| dir.join(if n == 1 { format!("{base}.{ext}") } else { format!("{base}-{n}.{ext}") }))
        .find(|p| !p.exists()).unwrap_or_else(|| dir.join(format!("{base}-{}.{ext}", std::process::id())));
    let body = serde_json::json!({ "id": id });
    match state.gateway.online_download(&device, &desk, "licencefile", &body, account.as_deref(), &path, magic).await {
        Ok(Download::Saved { bytes }) => Ok(Saved { status: "ok", path: Some(path.to_string_lossy().into_owned()), bytes: Some(bytes), answer: None }),
        Ok(Download::Answer(v)) => Ok(Saved { status: "error", path: None, bytes: None, answer: Some(v) }),
        Err(e) => Err(on_error(&app, &state, e)),
    }
}

#[derive(Serialize)]
struct SavedPath { path: String }

/// Saves a table the person chose from an opened backup (CSV or JSON, made on this computer) in the Downloads folder, never over an
/// existing file. Only a plain name ending in .csv or .json is accepted.
#[tauri::command]
async fn save_export(app: tauri::AppHandle, name: String, text: String) -> Result<SavedPath, SyncError> {
    let ok_name = (5..=120).contains(&name.len()) && name.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'.' || b == b'-') && !name.starts_with('.');
    let (stem, ext) = match name.rsplit_once('.') { Some((s, e)) if ok_name && (e == "csv" || e == "json") && !s.is_empty() => (s.to_string(), e.to_string()), _ => return Err(SyncError::Format) };
    let dir = app.path().download_dir().map_err(|_| SyncError::Disk)?;
    let path = (1..1000).map(|n| dir.join(if n == 1 { format!("{stem}.{ext}") } else { format!("{stem}-{n}.{ext}") }))
        .find(|p| !p.exists()).ok_or(SyncError::Disk)?;
    let part = path.with_extension("part");
    tokio::fs::write(&part, text.as_bytes()).await.map_err(|_| SyncError::Disk)?;
    if tokio::fs::rename(&part, &path).await.is_err() {
        let _ = tokio::fs::remove_file(&part).await;
        return Err(SyncError::Disk);
    }
    Ok(SavedPath { path: path.to_string_lossy().into_owned() })
}

fn main() {
    let gateway = Gateway::new(option_env!("MED_SYNC_BASE").unwrap_or(DEFAULT_BASE)).expect("MED sync address");
    tauri::Builder::default()
        .manage(AppState {
            gateway,
            account: Mutex::new(None),
            pending: Mutex::new(None),
            desk: Mutex::new(None),
            staff: Mutex::new(Vec::new()),
            store: Mutex::new(Err("not opened yet".into())),
            syncing: tokio::sync::Mutex::new(()),
            snapshot_at: Mutex::new(0),
            lan: lan_sync::new_state(),
        })
        .setup(|app| {
            let handle = app.handle().clone();
            *lock(&handle.state::<AppState>().store) = open_store(&handle);
            lan_sync::start(handle.clone());
            // The window: the app's own screens first; the website opens inside it once the person is in (site.rs).
            let site_host = handle.state::<AppState>().gateway.site().trim_start_matches("https://").trim_start_matches("http://").split(['/', ':']).next().unwrap_or("").to_string();
            let cfg = app.config().app.windows.first().cloned().ok_or("MED window settings missing")?;
            let nav_host = site_host.clone();
            tauri::WebviewWindowBuilder::from_config(app, &cfg)?
                .initialization_script(site::back_button_script(&site_host))
                .on_navigation(move |url| {
                    if site::allowed(url, &nav_host) {
                        return true;
                    }
                    if url.scheme() == "https" {
                        let _ = open::that_detached(url.as_str());
                    }
                    false
                })
                .build()?;
            site::watch(handle.clone());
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
            backup_download, import_template, licence_document, save_export, account_status, account_sign_in, account_verify, account_sign_out,
            start_sign_in, start_verify, start_roles, start_link, start_cancel, start_phone_send, start_phone_verify, start_google,
            lan_sync::lan_status, lan_sync::peer_records, record_numbered, site::open_site, public_prices])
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
