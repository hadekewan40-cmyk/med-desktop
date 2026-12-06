//! The encrypted local database of the MED desktop app (Phase 2 of the native app plan: the base of full offline).
//!
//! - The whole file is encrypted with SQLCipher (AES-256). The key is 32 random bytes made on first start and kept by the app in
//!   Windows Credential Manager, never next to the file. Without the key the file is unreadable noise.
//! - Everything a person records is an EVENT, appended to `events`. The database refuses to delete an event or change what it says;
//!   only its sending state moves on. Nothing recorded offline can be lost or quietly rewritten.
//! - Events wait in the queue (`queued`) until the hospital's gateway answers for them. Each has its own id, so sending twice is
//!   harmless: the gateway answers "duplicate" (offline.submit_event is idempotent on the event id).
//! - The downtime copy (the patients, beds and appointments the signed-in person may see) is kept in the same encrypted file, for
//!   that person only and for `SNAPSHOT_TTL_MS`. It is a copy, not a record: it is replaced on every refresh and dropped when stale.
//! - Offline sign-in: after a person signs in WITH the internet using their own code, an Argon2id hash of that code is kept here
//!   (never the code), for `OFFLINE_SIGN_IN_TTL_MS`. Without the internet they can sign in against it; 5 wrong codes lock them out
//!   on this computer for 15 minutes, and the count survives a restart.

mod numbers;
mod peers;
pub use numbers::Taken;
pub use peers::{PeerDevice, PeerRecord, SharedEvent, PEER_TTL_MS, SHARE_BATCH};

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::path::Path;

pub const KEY_LEN: usize = 32;
/// Kinds the hospital's gateway accepts today (apps/hospital/src/server/offline-submit.ts).
pub const KINDS: [&str; 42] = [
    "vitals", "check_in", "dose", "note",
    "fluid", "task_done", "assessment", "triage", // migration 7300
    "specimen_collect", "lab_results",            // migration 7400
    "dispense",                                   // migration 7500
    "rx", "lab_order", "order", "order_cancel",   // migration 7600
    "imaging_done", "imaging_not_done", "imaging_report", // migration 7700
    "transfusion_obs", "transfusion_end", "transfusion_reaction", // migration 7800
    "theatre_checklist", "theatre_stage", "anaesthesia_chart", "anaesthesia_stage", "recovery_score", // migration 7900
    "ews_obs", "ews_ack", "icu_vent", "icu_handover", // migration 8000
    "patient_register", "ed_arrival", "birth", // migration 8100
    "bed_move", "ed_care", "ed_decision", "discharge", "appt_no_show", "appt_cancel", // migration 8200
    "payment", "stock_issue", "po_receive", // migration 8300
];
const MAX_PAYLOAD: usize = 20_000;
/// After this many tries that the server asked to retry, an event stops being sent automatically and waits for a person.
pub const MAX_ATTEMPTS: i64 = 50;
/// How long a downtime copy may be shown. The hospital holds vitals and notes recorded more than 72 hours ago for review, so an older
/// list is no use for recording either.
pub const SNAPSHOT_TTL_MS: i64 = 72 * 3_600_000;
/// How long after their last sign-in with the internet a person may still sign in on this computer without it.
pub const OFFLINE_SIGN_IN_TTL_MS: i64 = 72 * 3_600_000;
pub const OFFLINE_MAX_FAILURES: i64 = 5;
pub const OFFLINE_LOCK_MS: i64 = 15 * 60_000;

#[derive(Debug, PartialEq, Eq)]
pub enum StoreError {
    /// The key does not open this file (a different key, or the file is not ours).
    WrongKey,
    Invalid(&'static str),
    Db(String),
}

impl From<rusqlite::Error> for StoreError {
    fn from(e: rusqlite::Error) -> Self {
        StoreError::Db(e.to_string())
    }
}

pub type Result<T> = std::result::Result<T, StoreError>;

/// A new random key for a new database.
pub fn new_key() -> [u8; KEY_LEN] {
    let mut k = [0u8; KEY_LEN];
    getrandom::fill(&mut k).expect("the system's random source");
    k
}

pub fn key_to_hex(k: &[u8; KEY_LEN]) -> String {
    k.iter().map(|b| format!("{b:02x}")).collect()
}

pub fn key_from_hex(s: &str) -> Option<[u8; KEY_LEN]> {
    if s.len() != KEY_LEN * 2 || !s.bytes().all(|c| c.is_ascii_hexdigit()) {
        return None;
    }
    let mut k = [0u8; KEY_LEN];
    for (i, k) in k.iter_mut().enumerate() {
        *k = u8::from_str_radix(&s[i * 2..i * 2 + 2], 16).ok()?;
    }
    Some(k)
}

/// One event as the gateway wants it (`SendEvent`).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Event {
    pub id: String,
    pub kind: String,
    pub subject: String,
    pub payload: serde_json::Value,
    pub device_time: String,
    pub clock_offset_ms: Option<i64>,
}

/// The gateway's answer for one event (`EventResult`).
#[derive(Debug, Clone, Deserialize, PartialEq)]
#[serde(untagged)]
pub enum EventResult {
    Done { id: String, ok: bool, status: String, #[serde(rename = "caseId")] case_id: Option<String>, message: Option<String> },
    NotDone { id: String, ok: bool, retry: bool, message: String },
}

#[derive(Debug, Default, Serialize, PartialEq, Eq)]
pub struct Counts {
    pub queued: i64,
    pub sent: i64,
    /// Kept with a review case on the server (a conflict): both records exist, a person decides.
    pub held: i64,
    pub rejected: i64,
    /// Needs a person: the server refused it for good, or it was tried too many times.
    pub failed: i64,
}

pub struct Store {
    db: Connection,
}

const SCHEMA: &str = r#"
create table if not exists events (
  seq          integer primary key autoincrement,
  id           text not null unique,
  kind         text not null,
  subject      text not null,
  payload      text not null,
  device_time  text not null,
  person       text not null,
  recorded_at  integer not null,
  state        text not null default 'queued' check (state in ('queued','sent','held','rejected','failed')),
  attempts     integer not null default 0,
  case_id      text,
  last_message text
);
create index if not exists events_queued on events (seq) where state = 'queued';

-- An event is never deleted and what it says never changes; only its sending state moves on.
create trigger if not exists events_no_delete before delete on events
begin select raise(abort, 'events are never deleted'); end;
create trigger if not exists events_fixed before update of id, kind, subject, payload, device_time, person, recorded_at on events
begin select raise(abort, 'an event cannot be changed'); end;

create table if not exists meta (key text primary key, value text not null);

-- Who may sign in on this computer without the internet: an Argon2id hash of their own code (PHC string), never the code.
create table if not exists offline_people (
  person       text primary key,
  name         text not null,
  pin_hash     text not null,
  saved_at     integer not null,
  failures     integer not null default 0,
  locked_until integer not null default 0
);

-- Who may sign in with their MED account (email and password) on this computer without the internet: an Argon2id hash of the
-- password (PHC string), never the password, keyed by the email in lower case.
create table if not exists offline_accounts (
  email        text primary key,
  person       text not null,
  name         text not null,
  pin_hash     text not null,
  saved_at     integer not null,
  failures     integer not null default 0,
  locked_until integer not null default 0
);

-- The last downtime copy: one row, for one person.
create table if not exists snapshot (
  one      integer primary key check (one = 1),
  person   text not null,
  body     text not null,
  saved_at integer not null
);
"#;

impl Store {
    /// Opens (or creates) the encrypted database at `path` with `key`. A wrong key is `WrongKey`, and the file is left untouched.
    pub fn open(path: &Path, key: &[u8; KEY_LEN]) -> Result<Self> {
        let db = Connection::open(path)?;
        db.execute_batch(&format!("pragma key = \"x'{}'\";", key_to_hex(key)))?;
        // SQLCipher only checks the key on the first read.
        if db.query_row("select count(*) from sqlite_master", [], |r| r.get::<_, i64>(0)).is_err() {
            return Err(StoreError::WrongKey);
        }
        db.execute_batch("pragma journal_mode = wal; pragma synchronous = full; pragma foreign_keys = on;")?;
        db.execute_batch(SCHEMA)?;
        db.execute_batch(peers::PEER_SCHEMA)?;
        db.execute_batch(numbers::NUMBERS_SCHEMA)?;
        Ok(Self { db })
    }

    /// Appends one event to the queue and returns its id. `person` is the signed-in staff member's id (who recorded it).
    pub fn record(&self, kind: &str, subject: &str, payload: &serde_json::Value, person: &str, now_ms: i64) -> Result<String> {
        if !KINDS.contains(&kind) {
            return Err(StoreError::Invalid("kind"));
        }
        if uuid::Uuid::parse_str(subject).is_err() || uuid::Uuid::parse_str(person).is_err() {
            return Err(StoreError::Invalid("id"));
        }
        if !payload.is_object() {
            return Err(StoreError::Invalid("payload"));
        }
        let text = payload.to_string();
        if text.len() > MAX_PAYLOAD {
            return Err(StoreError::Invalid("payload too large"));
        }
        let id = uuid::Uuid::new_v4().to_string();
        let device_time = iso_ms(now_ms);
        self.db.execute(
            "insert into events (id, kind, subject, payload, device_time, person, recorded_at) values (?1,?2,?3,?4,?5,?6,?7)",
            params![id, kind, subject, text, device_time, person, now_ms],
        )?;
        Ok(id)
    }

    /// The oldest waiting events, at most `limit`, ready to send (with the last known clock difference to the server).
    /// The oldest waiting events recorded by `person`. The hospital writes each event as the person who sends it, so an event is
    /// only ever sent in its own author's session: another person's events wait until that person signs in with the internet.
    pub fn pending(&self, person: &str, limit: usize) -> Result<Vec<Event>> {
        let offset = self.clock_offset()?;
        let mut st = self.db.prepare("select id, kind, subject, payload, device_time from events where state = 'queued' and person = ?1 order by seq limit ?2")?;
        let rows = st.query_map(params![person, limit as i64], |r| {
            let payload: String = r.get(3)?;
            Ok(Event {
                id: r.get(0)?,
                kind: r.get(1)?,
                subject: r.get(2)?,
                payload: serde_json::from_str(&payload).unwrap_or(serde_json::Value::Null),
                device_time: r.get(4)?,
                clock_offset_ms: offset,
            })
        })?;
        Ok(rows.collect::<std::result::Result<_, _>>()?)
    }

    /// Records the gateway's answers in one transaction. Unknown ids are ignored.
    pub fn apply_results(&mut self, results: &[EventResult]) -> Result<()> {
        let tx = self.db.transaction()?;
        for r in results {
            match r {
                EventResult::Done { id, status, case_id, message, .. } => {
                    let state = match status.as_str() {
                        "applied" | "duplicate" => "sent",
                        "held" => "held",
                        "rejected" => "rejected",
                        _ => "failed",
                    };
                    tx.execute(
                        "update events set state = ?2, case_id = ?3, last_message = ?4, attempts = attempts + 1 where id = ?1 and state = 'queued'",
                        params![id, state, case_id, message],
                    )?;
                }
                EventResult::NotDone { id, retry, message, .. } => {
                    tx.execute(
                        "update events set attempts = attempts + 1, last_message = ?3,
                           state = case when not ?2 or attempts + 1 >= ?4 then 'failed' else 'queued' end
                         where id = ?1 and state = 'queued'",
                        params![id, retry, message, MAX_ATTEMPTS],
                    )?;
                }
            }
        }
        tx.commit()?;
        Ok(())
    }

    pub fn counts(&self) -> Result<Counts> {
        let mut c = Counts::default();
        let mut st = self.db.prepare("select state, count(*) from events group by state")?;
        let mut rows = st.query([])?;
        while let Some(r) = rows.next()? {
            let n: i64 = r.get(1)?;
            match r.get::<_, String>(0)?.as_str() {
                "queued" => c.queued = n,
                "sent" => c.sent = n,
                "held" => c.held = n,
                "rejected" => c.rejected = n,
                _ => c.failed += n,
            }
        }
        Ok(c)
    }

    /// The server's clock minus this computer's, from the last answer (sent with every event so the server can correct times).
    pub fn set_clock_offset(&self, ms: i64) -> Result<()> {
        self.db.execute("insert into meta (key, value) values ('clock_offset_ms', ?1) on conflict (key) do update set value = excluded.value", [ms.to_string()])?;
        Ok(())
    }

    pub fn clock_offset(&self) -> Result<Option<i64>> {
        let v: Option<String> = self.db.query_row("select value from meta where key = 'clock_offset_ms'", [], |r| r.get(0)).optional()?;
        Ok(v.and_then(|s| s.parse().ok()))
    }
}

impl Store {
    /// Keeps `body` as the downtime copy of `person`, replacing whatever copy was there (of anyone).
    pub fn save_snapshot(&self, person: &str, body: &serde_json::Value, now_ms: i64) -> Result<()> {
        if uuid::Uuid::parse_str(person).is_err() || !body.is_object() {
            return Err(StoreError::Invalid("snapshot"));
        }
        self.db.execute(
            "insert into snapshot (one, person, body, saved_at) values (1, ?1, ?2, ?3)
             on conflict (one) do update set person = excluded.person, body = excluded.body, saved_at = excluded.saved_at",
            params![person, body.to_string(), now_ms],
        )?;
        Ok(())
    }

    /// The copy of `person` and when it was saved. Another person's copy is never handed out, and a stale copy is dropped.
    pub fn snapshot_for(&self, person: &str, now_ms: i64) -> Result<Option<(serde_json::Value, i64)>> {
        let row: Option<(String, String, i64)> = self.db
            .query_row("select person, body, saved_at from snapshot where one = 1", [], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
            .optional()?;
        let Some((who, body, saved)) = row else { return Ok(None) };
        if now_ms - saved > SNAPSHOT_TTL_MS || saved - now_ms > SNAPSHOT_TTL_MS {
            self.forget_snapshot()?;
            return Ok(None);
        }
        if who != person {
            return Ok(None);
        }
        Ok(serde_json::from_str(&body).ok().map(|v| (v, saved)))
    }

    pub fn forget_snapshot(&self) -> Result<()> {
        self.db.execute("delete from snapshot", [])?;
        Ok(())
    }
}

/// The answer to an offline sign-in.
#[derive(Debug, PartialEq, Eq)]
pub enum OfflineCheck {
    Ok { name: String },
    /// Wrong code; `left` tries before the lock.
    Wrong { left: i64 },
    Locked { until_ms: i64 },
    /// Never signed in here with the internet, or too long ago: they must sign in with the internet first.
    Unknown,
}

/// The two kinds of offline sign-in share one check: a name-and-code person (by id) or a MED account (by email).
#[derive(Clone, Copy)]
enum Secret {
    Pin,
    Account,
}

impl Secret {
    fn table(self) -> &'static str {
        match self { Secret::Pin => "offline_people", Secret::Account => "offline_accounts" }
    }
    fn key(self) -> &'static str {
        match self { Secret::Pin => "person", Secret::Account => "email" }
    }
}

fn hash_secret(secret: &str) -> Result<String> {
    use argon2::password_hash::{PasswordHasher, SaltString};
    let mut raw = [0u8; 16];
    getrandom::fill(&mut raw).map_err(|_| StoreError::Invalid("random"))?;
    let salt = SaltString::encode_b64(&raw).map_err(|_| StoreError::Invalid("salt"))?;
    Ok(argon2::Argon2::default().hash_password(secret.as_bytes(), &salt).map_err(|_| StoreError::Invalid("hash"))?.to_string())
}

/// An email as the offline table keys it.
fn email_key(email: &str) -> Option<String> {
    let e = email.trim().to_lowercase();
    (e.len() >= 3 && e.len() <= 320 && e.contains('@') && !e.contains(char::is_whitespace)).then_some(e)
}

impl Store {
    /// Remembers `person`'s own code for offline sign-in (after the hospital accepted it). Replaces an older code and clears the count.
    pub fn remember_pin(&self, person: &str, name: &str, pin: &str, now_ms: i64) -> Result<()> {
        if uuid::Uuid::parse_str(person).is_err() || pin.len() != 6 || !pin.bytes().all(|b| b.is_ascii_digit()) {
            return Err(StoreError::Invalid("offline sign-in"));
        }
        let hash = hash_secret(pin)?;
        self.db.execute(
            "insert into offline_people (person, name, pin_hash, saved_at) values (?1, ?2, ?3, ?4)
             on conflict (person) do update set name = excluded.name, pin_hash = excluded.pin_hash, saved_at = excluded.saved_at,
               failures = 0, locked_until = 0",
            params![person, name, hash, now_ms],
        )?;
        Ok(())
    }

    /// Remembers a MED account for offline sign-in, after the hospital accepted its email, password and two-step code. Only a hash
    /// of the password is kept. Replaces an older one and clears the count.
    pub fn remember_account(&self, email: &str, person: &str, name: &str, password: &str, now_ms: i64) -> Result<()> {
        let key = email_key(email).ok_or(StoreError::Invalid("offline sign-in"))?;
        if uuid::Uuid::parse_str(person).is_err() || password.is_empty() || password.len() > 1024 {
            return Err(StoreError::Invalid("offline sign-in"));
        }
        let hash = hash_secret(password)?;
        self.db.execute(
            "insert into offline_accounts (email, person, name, pin_hash, saved_at) values (?1, ?2, ?3, ?4, ?5)
             on conflict (email) do update set person = excluded.person, name = excluded.name, pin_hash = excluded.pin_hash,
               saved_at = excluded.saved_at, failures = 0, locked_until = 0",
            params![key, person, name, hash, now_ms],
        )?;
        Ok(())
    }

    /// Checks a code without the internet. Every wrong code is counted before the answer, in the database.
    pub fn check_pin(&self, person: &str, pin: &str, now_ms: i64) -> Result<OfflineCheck> {
        Ok(self.check_secret(Secret::Pin, person, pin, now_ms)?.0)
    }

    /// Checks a MED account's email and password without the internet; with `Ok`, also the person's id. Counted like a code.
    pub fn check_account(&self, email: &str, password: &str, now_ms: i64) -> Result<(OfflineCheck, Option<String>)> {
        let Some(key) = email_key(email) else { return Ok((OfflineCheck::Unknown, None)) };
        let (check, person) = self.check_secret(Secret::Account, &key, password, now_ms)?;
        Ok(if matches!(check, OfflineCheck::Ok { .. }) { (check, person) } else { (check, None) })
    }

    /// One MED account may no longer sign in offline (the hospital refused its password, or ended its access).
    pub fn forget_account(&self, email: &str) -> Result<()> {
        if let Some(key) = email_key(email) {
            self.db.execute("delete from offline_accounts where email = ?1", [key])?;
        }
        Ok(())
    }

    fn check_secret(&self, kind: Secret, key: &str, secret: &str, now_ms: i64) -> Result<(OfflineCheck, Option<String>)> {
        use argon2::password_hash::{PasswordHash, PasswordVerifier};
        let (t, k) = (kind.table(), kind.key());
                let row: Option<(String, String, String, i64, i64, i64)> = self.db
            .query_row(&format!("select person, name, pin_hash, saved_at, failures, locked_until from {t} where {k} = ?1"), [key],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?)))
            .optional()?;
        let Some((who, name, hash, saved, failures, locked_until)) = row else { return Ok((OfflineCheck::Unknown, None)) };
        if now_ms - saved > OFFLINE_SIGN_IN_TTL_MS || saved - now_ms > OFFLINE_SIGN_IN_TTL_MS {
            self.db.execute(&format!("delete from {t} where {k} = ?1"), [key])?;
            return Ok((OfflineCheck::Unknown, None));
        }
        if locked_until > now_ms {
            return Ok((OfflineCheck::Locked { until_ms: locked_until }, None));
        }
        let failures = if locked_until > 0 { 0 } else { failures };
        let parsed = PasswordHash::new(&hash).map_err(|_| StoreError::Invalid("stored hash"))?;
        if argon2::Argon2::default().verify_password(secret.as_bytes(), &parsed).is_ok() {
            self.db.execute(&format!("update {t} set failures = 0, locked_until = 0 where {k} = ?1"), [key])?;
            return Ok((OfflineCheck::Ok { name }, Some(who)));
        }
        let failures = failures + 1;
        if failures >= OFFLINE_MAX_FAILURES {
            let until = now_ms + OFFLINE_LOCK_MS;
            self.db.execute(&format!("update {t} set failures = 0, locked_until = ?2 where {k} = ?1"), params![key, until])?;
            return Ok((OfflineCheck::Locked { until_ms: until }, None));
        }
        self.db.execute(&format!("update {t} set failures = ?2, locked_until = 0 where {k} = ?1"), params![key, failures])?;
        Ok((OfflineCheck::Wrong { left: OFFLINE_MAX_FAILURES - failures }, None))
    }

    /// The people who may sign in without the internet now (id, name), by name.
    pub fn offline_people(&self, now_ms: i64) -> Result<Vec<(String, String)>> {
        let mut st = self.db.prepare("select person, name from offline_people where saved_at >= ?1 and saved_at <= ?2 order by name")?;
        let rows = st.query_map(params![now_ms - OFFLINE_SIGN_IN_TTL_MS, now_ms + OFFLINE_SIGN_IN_TTL_MS], |r| Ok((r.get(0)?, r.get(1)?)))?;
        Ok(rows.collect::<std::result::Result<_, _>>()?)
    }

    /// One person may no longer sign in offline (the hospital refused their code, or ended their access).
    pub fn forget_pin(&self, person: &str) -> Result<()> {
        self.db.execute("delete from offline_people where person = ?1", [person])?;
        Ok(())
    }

    /// The device was unlinked: nobody may sign in offline any more, and the downtime copy goes too. Recorded events stay.
    pub fn forget_people(&self) -> Result<()> {
        self.db.execute_batch("delete from offline_people; delete from offline_accounts; delete from snapshot;")?;
        Ok(())
    }
}

/// Milliseconds since 1970 as an ISO-8601 UTC time (no date library needed).
pub fn iso_ms(ms: i64) -> String {
    let secs = ms.div_euclid(1000);
    let milli = ms.rem_euclid(1000);
    let days = secs.div_euclid(86_400);
    let rem = secs.rem_euclid(86_400);
    // Civil date from days since 1970-01-01 (Howard Hinnant's algorithm).
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + if m <= 2 { 1 } else { 0 };
    format!("{y:04}-{m:02}-{d:02}T{:02}:{:02}:{:02}.{milli:03}Z", rem / 3600, rem % 3600 / 60, rem % 60)
}

/// Reads the gateway's `serverTime` ("2026-12-04T19:00:00.000Z") back into milliseconds since 1970. Anything else is `None`.
pub fn parse_iso_ms(s: &str) -> Option<i64> {
    let b = s.as_bytes();
    if b.len() != 24 || b[4] != b'-' || b[7] != b'-' || b[10] != b'T' || b[13] != b':' || b[16] != b':' || b[19] != b'.' || b[23] != b'Z' {
        return None;
    }
    let n = |a: usize, z: usize| s.get(a..z)?.parse::<i64>().ok();
    let (y, m, d) = (n(0, 4)?, n(5, 7)?, n(8, 10)?);
    let (hh, mm, ss, ms) = (n(11, 13)?, n(14, 16)?, n(17, 19)?, n(20, 23)?);
    if !(1..=12).contains(&m) || !(1..=31).contains(&d) || hh > 23 || mm > 59 || ss > 60 {
        return None;
    }
    // Days since 1970-01-01 (inverse of iso_ms).
    let y2 = if m <= 2 { y - 1 } else { y };
    let era = y2.div_euclid(400);
    let yoe = y2 - era * 400;
    let mp = if m > 2 { m - 3 } else { m + 9 };
    let doy = (153 * mp + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days = era * 146_097 + doe - 719_468;
    Some(((days * 86_400 + hh * 3600 + mm * 60 + ss) * 1000) + ms)
}

#[cfg(test)]
mod tests;
