//! The client of the hospital's sync gateway (apps/hospital/src/app/api/sync/v1).
//!
//! The app never holds database credentials. It proves which device it is with the device token it received once, by pairing code,
//! and who is working with the name-and-code session token. Both stay in Rust: the app's screens never see either token.
//! Every answer the gateway refuses becomes one `SyncError`, whose `code` the screens turn into words.

use serde::{Deserialize, Serialize};
use std::time::Duration;

/// The hospital system the app talks to.
pub const DEFAULT_BASE: &str = "https://medflow.dpdns.org";
const DEVICE_HEADER: &str = "x-med-device";
const ACCOUNT_HEADER: &str = "x-med-account";

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "code", rename_all = "snake_case")]
pub enum SyncError {
    /// No answer: no internet, the server unreachable, or too slow.
    Offline,
    /// The device is not linked (any more): unlinked, expired, or the hospital stopped.
    Device,
    DeviceLocked,
    Wrong,
    Locked { until: String },
    /// The person must choose their own code first.
    NewPin,
    Weak,
    Same,
    /// The code session ended (signed out, unlinked, or a new code was set).
    Ended,
    Throttled,
    Format,
    Invalid,
    /// The person's role may not read patients, so there is no downtime copy for them.
    NoAccess,
    /// No internet, and this person has not signed in on this computer with the internet lately: offline sign-in needs that first.
    FirstOnline,
    /// The full account (administration sections) is not signed in, ended, or timed out: sign in with it again.
    Account,
    /// The email belongs to another person than the one signed in with their code on this computer.
    OtherPerson,
    /// Wrong two-step code.
    Code,
    /// A file could not be written on this computer (no space, no permission).
    Disk,
    Failed,
}

#[derive(Deserialize, Default)]
struct ErrorBody {
    error: Option<String>,
    until: Option<String>,
}

/// Turns a refused answer into a `SyncError`. Unknown words are `Failed`, never a guess.
pub fn error_from(status: u16, body: &str) -> SyncError {
    let b: ErrorBody = serde_json::from_str(body).unwrap_or_default();
    match (status, b.error.as_deref()) {
        (_, Some("device")) => SyncError::Device,
        (_, Some("device_locked")) => SyncError::DeviceLocked,
        (_, Some("wrong")) => SyncError::Wrong,
        (_, Some("locked")) => SyncError::Locked { until: b.until.unwrap_or_default() },
        (_, Some("new_pin")) => SyncError::NewPin,
        (_, Some("weak")) => SyncError::Weak,
        (_, Some("same")) => SyncError::Same,
        (_, Some("ended")) => SyncError::Ended,
        (_, Some("throttled")) | (429, _) => SyncError::Throttled,
        (_, Some("format")) => SyncError::Format,
        (_, Some("no_access" | "no_module")) => SyncError::NoAccess,
        (_, Some("account" | "mfa")) => SyncError::Account,
        (_, Some("other_person")) => SyncError::OtherPerson,
        (_, Some("code")) => SyncError::Code,
        (401, _) => SyncError::Invalid,
        _ => SyncError::Failed,
    }
}

/// An online section's name: lowercase letters only.
pub fn valid_section(s: &str) -> bool {
    (2..=20).contains(&s.len()) && s.bytes().all(|b| b.is_ascii_lowercase())
}

fn valid_key(k: &str) -> bool {
    (1..=40).contains(&k.len()) && k.bytes().next().is_some_and(|b| b.is_ascii_alphabetic()) && k.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_')
}

/// A pairing code as people type it: spaces and dashes ignored, small letters accepted. The same rule as the gateway.
pub fn normalize_code(raw: &str) -> Option<String> {
    let code: String = raw.chars().filter(|c| !c.is_whitespace() && *c != '-').collect::<String>().to_uppercase();
    let ok = code.len() == 10 && code.chars().all(|c| matches!(c, 'A'..='H' | 'J'..='N' | 'P'..='Z' | '2'..='9'));
    ok.then_some(code)
}

/// Six digits, as the gateway wants. Whether it is easy to guess is the gateway's decision.
pub fn valid_pin(pin: &str) -> bool {
    pin.len() == 6 && pin.chars().all(|c| c.is_ascii_digit())
}

fn is_token(t: &str) -> bool {
    t.len() == 64 && t.chars().all(|c| matches!(c, '0'..='9' | 'a'..='f'))
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq)]
pub struct Paired {
    pub token: String,
    pub hospital: String,
    pub device: String,
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq)]
pub struct Staff {
    pub id: String,
    pub name: String,
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq)]
pub struct Roster {
    pub hospital: String,
    pub device: String,
    pub staff: Vec<Staff>,
}

#[derive(Debug, Clone, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SignedIn {
    pub token: String,
    pub must_change_pin: bool,
}

#[derive(Debug, Clone, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SentEvents {
    pub results: Vec<serde_json::Value>,
    pub server_time: String,
}

/// The full account's tokens. Kept by the app's process in memory only, never written anywhere and never given to the screens.
#[derive(Deserialize, Clone, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AccountTokens {
    pub access_token: String,
    pub refresh_token: String,
    /// Milliseconds since 1970.
    pub expires_at: i64,
}

impl std::fmt::Debug for AccountTokens {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result { f.write_str("AccountTokens(…)") }
}

/// Where an account sign-in stands after a step.
#[derive(Debug, PartialEq, Eq)]
pub enum AccountStep {
    /// Signed in with two-step verification done.
    Ready { tokens: AccountTokens, name: String },
    /// Password accepted; the two-step code is owed (the tokens are only good for that step).
    Challenge { tokens: AccountTokens },
    /// Two-step verification is not set up yet: done once on the website.
    Enroll,
}

#[derive(Deserialize)]
struct AccountAnswer {
    step: String,
    tokens: Option<AccountTokens>,
    name: Option<String>,
}

fn is_jwt(t: &str) -> bool {
    t.len() <= 8000 && t.split('.').count() == 3 && t.split('.').all(|p| !p.is_empty() && p.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_'))
}

/// What a file write answered: the file saved (its size), or the section's JSON (a refusal).
#[derive(Debug, PartialEq)]
pub enum Download {
    Saved { bytes: u64 },
    Answer(serde_json::Value),
}

/// A write's body: a flat object of form fields (text, numbers, booleans). Up to 300 fields: a delivery of a purchase order sends
/// five per line.
fn is_flat_form(body: &serde_json::Value) -> bool {
    body.as_object().is_some_and(|o| o.len() <= 300 && o.iter().all(|(k, v)| valid_key(k) && (v.is_string() || v.is_number() || v.is_boolean() || v.is_null())))
}

pub struct Gateway {
    base: String,
    http: reqwest::Client,
}

impl Gateway {
    /// `base` must be https, except a loopback address for tests.
    pub fn new(base: &str) -> Result<Self, SyncError> {
        let base = base.trim_end_matches('/').to_string();
        let local = base.starts_with("http://127.0.0.1:");
        if !base.starts_with("https://") && !local {
            return Err(SyncError::Failed);
        }
        let http = reqwest::Client::builder()
            .https_only(!local)
            .timeout(Duration::from_secs(20))
            .connect_timeout(Duration::from_secs(8))
            .user_agent(concat!("MED-desktop/", env!("CARGO_PKG_VERSION")))
            .build()
            .map_err(|_| SyncError::Failed)?;
        Ok(Self { base, http })
    }

    fn url(&self, path: &str) -> String {
        format!("{}/api/sync/v1/{path}", self.base)
    }

    async fn send(&self, req: reqwest::RequestBuilder) -> Result<(u16, String), SyncError> {
        let res = req.send().await.map_err(|e| if e.is_connect() || e.is_timeout() { SyncError::Offline } else { SyncError::Failed })?;
        let status = res.status().as_u16();
        let body = res.text().await.map_err(|_| SyncError::Offline)?;
        Ok((status, body))
    }

    fn parse<T: for<'de> Deserialize<'de>>(status: u16, body: &str) -> Result<T, SyncError> {
        if status != 200 {
            return Err(error_from(status, body));
        }
        serde_json::from_str(body).map_err(|_| SyncError::Failed)
    }

    /// Spends a one-time pairing code; the answer holds this device's own token.
    pub async fn pair(&self, raw_code: &str) -> Result<Paired, SyncError> {
        let code = normalize_code(raw_code).ok_or(SyncError::Format)?;
        let (s, b) = self.send(self.http.post(self.url("pair")).json(&serde_json::json!({ "code": code }))).await?;
        let p: Paired = Self::parse(s, &b)?;
        if !is_token(&p.token) {
            return Err(SyncError::Failed);
        }
        Ok(p)
    }

    pub async fn roster(&self, device: &str) -> Result<Roster, SyncError> {
        let (s, b) = self.send(self.http.get(self.url("roster")).header(DEVICE_HEADER, device)).await?;
        Self::parse(s, &b).map_err(|e| if e == SyncError::Invalid { SyncError::Device } else { e })
    }

    pub async fn sign_in(&self, device: &str, user: &str, pin: &str) -> Result<SignedIn, SyncError> {
        if !valid_pin(pin) {
            return Err(SyncError::Format);
        }
        let body = serde_json::json!({ "user": user, "pin": pin });
        let (s, b) = self.send(self.http.post(self.url("session")).header(DEVICE_HEADER, device).json(&body)).await?;
        let r: SignedIn = Self::parse(s, &b)?;
        if !is_token(&r.token) {
            return Err(SyncError::Failed);
        }
        Ok(r)
    }

    pub async fn change_pin(&self, desk: &str, pin: &str) -> Result<(), SyncError> {
        if !valid_pin(pin) {
            return Err(SyncError::Format);
        }
        let req = self.http.post(self.url("pin")).header("authorization", format!("Desk {desk}")).json(&serde_json::json!({ "pin": pin }));
        let (s, b) = self.send(req).await?;
        if s == 204 { Ok(()) } else { Err(error_from(s, &b)) }
    }

    /// Sends waiting events (at most 25 are taken per call). Answers the gateway's per-event results as they came, and its clock.
    /// A refused code session (401) is `Ended`: the person signs in again, and the events keep waiting.
    pub async fn send_events<E: Serialize>(&self, device: &str, desk: &str, events: &[E]) -> Result<SentEvents, SyncError> {
        let req = self.http.post(self.url("events")).header(DEVICE_HEADER, device)
            .header("authorization", format!("Desk {desk}")).json(&serde_json::json!({ "events": events }));
        let (s, b) = self.send(req).await?;
        Self::parse(s, &b).map_err(|e| match e {
            SyncError::Invalid => SyncError::Ended,
            SyncError::NewPin => SyncError::NewPin,
            other => other,
        })
    }

    /// The downtime copy for the signed-in person: the patients, beds and appointments their role may see, as the website builds it.
    /// Answers the copy itself (an object with version 1); anything else is `Failed`, never a guess.
    pub async fn snapshot(&self, device: &str, desk: &str) -> Result<serde_json::Value, SyncError> {
        let req = self.http.get(self.url("snapshot")).header(DEVICE_HEADER, device).header("authorization", format!("Desk {desk}"));
        let (s, b) = self.send(req).await?;
        let mut body: serde_json::Value = Self::parse(s, &b).map_err(|e| if e == SyncError::Invalid { SyncError::Ended } else { e })?;
        let snap = body.get_mut("snapshot").map(serde_json::Value::take).unwrap_or_default();
        let ok = snap.get("v").and_then(serde_json::Value::as_i64) == Some(1)
            && snap.pointer("/user/id").and_then(serde_json::Value::as_str).is_some()
            && snap.get("branches").is_some_and(serde_json::Value::is_array)
            && snap.get("patients").is_some_and(serde_json::Value::is_object);
        if ok { Ok(snap) } else { Err(SyncError::Failed) }
    }

    fn with_account(req: reqwest::RequestBuilder, account: Option<&str>) -> reqwest::RequestBuilder {
        match account { Some(a) => req.header(ACCOUNT_HEADER, a), None => req }
    }

    /// One step of the full account sign-in (`signin`, `verify`, `refresh`), from this device and the code session of the same person.
    pub async fn account(&self, device: &str, desk: &str, body: &serde_json::Value, account: Option<&str>) -> Result<AccountStep, SyncError> {
        let req = self.http.post(self.url("account")).header(DEVICE_HEADER, device).header("authorization", format!("Desk {desk}")).json(body);
        let (s, b) = self.send(Self::with_account(req, account)).await?;
        let a: AccountAnswer = Self::parse(s, &b).map_err(|e| if e == SyncError::Invalid { SyncError::Ended } else { e })?;
        let tokens = a.tokens.filter(|t| is_jwt(&t.access_token) && !t.refresh_token.is_empty() && t.refresh_token.len() <= 512);
        match (a.step.as_str(), tokens) {
            ("enroll", _) => Ok(AccountStep::Enroll),
            ("challenge", Some(tokens)) => Ok(AccountStep::Challenge { tokens }),
            ("ok", Some(tokens)) => Ok(AccountStep::Ready { tokens, name: a.name.unwrap_or_default() }),
            _ => Err(SyncError::Failed),
        }
    }

    /// Ends the full account at the identity provider. Best effort.
    pub async fn account_sign_out(&self, device: &str, desk: &str, account: &str) -> Result<(), SyncError> {
        let req = self.http.post(self.url("account")).header(DEVICE_HEADER, device).header("authorization", format!("Desk {desk}"))
            .header(ACCOUNT_HEADER, account).json(&serde_json::json!({ "op": "signout" }));
        let (s, _) = self.send(req).await?;
        if s == 204 { Ok(()) } else { Err(SyncError::Failed) }
    }

    /// An online section (billing, claims, administration…): read live as the signed-in person. `section` is a plain word and the
    /// query short text, so a screen can never point the request anywhere else. Answers the section's JSON as it is.
    pub async fn online_read(&self, device: &str, desk: &str, section: &str, query: &[(String, String)], account: Option<&str>) -> Result<serde_json::Value, SyncError> {
        if !valid_section(section) || query.len() > 12 || query.iter().any(|(k, v)| !valid_key(k) || v.len() > 200) {
            return Err(SyncError::Format);
        }
        let req = self.http.get(self.url(&format!("online/{section}"))).query(query).header(DEVICE_HEADER, device).header("authorization", format!("Desk {desk}"));
        let (s, b) = self.send(Self::with_account(req, account)).await?;
        Self::parse(s, &b).map_err(|e| if e == SyncError::Invalid { SyncError::Ended } else { e })
    }

    /// A write in an online section: a flat object of form fields, checked by the server exactly as the web screen's form. The
    /// answer is the screen's own result ({"status": "ok" | "error", "message", "fields"}).
    pub async fn online_write(&self, device: &str, desk: &str, section: &str, body: &serde_json::Value, account: Option<&str>) -> Result<serde_json::Value, SyncError> {
        let flat = is_flat_form(body);
        if !valid_section(section) || !flat {
            return Err(SyncError::Format);
        }
        // Up to a minute, as the server allows: an import checks and writes thousands of rows in one call.
        let req = self.http.post(self.url(&format!("online/{section}"))).timeout(Duration::from_secs(60))
            .header(DEVICE_HEADER, device).header("authorization", format!("Desk {desk}")).json(body);
        let (s, b) = self.send(Self::with_account(req, account)).await?;
        Self::parse(s, &b).map_err(|e| if e == SyncError::Invalid { SyncError::Ended } else { e })
    }

    /// A write that answers a FILE (the hospital's encrypted backup): the body is written to `path` as it arrives, never held in
    /// memory, through a ".part" file that only becomes `path` once complete and starting with `magic`. A JSON answer (the
    /// section's refusal) comes back as it is. Up to five minutes: a large hospital takes time to read and encrypt.
    pub async fn online_download(&self, device: &str, desk: &str, section: &str, body: &serde_json::Value, account: Option<&str>, path: &std::path::Path, magic: &[u8]) -> Result<Download, SyncError> {
        use tokio::io::AsyncWriteExt;
        let flat = is_flat_form(body);
        if !valid_section(section) || !flat {
            return Err(SyncError::Format);
        }
        let req = self.http.post(self.url(&format!("online/{section}"))).timeout(Duration::from_secs(300))
            .header(DEVICE_HEADER, device).header("authorization", format!("Desk {desk}")).json(body);
        let mut res = Self::with_account(req, account).send().await.map_err(|e| if e.is_connect() || e.is_timeout() { SyncError::Offline } else { SyncError::Failed })?;
        let status = res.status().as_u16();
        let file_answer = res.headers().get("content-type").and_then(|v| v.to_str().ok()).is_some_and(|v| v.starts_with("application/octet-stream"));
        if status != 200 || !file_answer {
            let text = res.text().await.map_err(|_| SyncError::Offline)?;
            return Self::parse(status, &text).map(Download::Answer).map_err(|e| if e == SyncError::Invalid { SyncError::Ended } else { e });
        }
        let part = path.with_extension("part");
        let mut out = tokio::fs::File::create(&part).await.map_err(|_| SyncError::Disk)?;
        let mut bytes: u64 = 0;
        let mut head: Vec<u8> = Vec::new();
        let written: Result<(), SyncError> = async {
            while let Some(chunk) = res.chunk().await.map_err(|_| SyncError::Offline)? {
                if head.len() < magic.len() {
                    head.extend(chunk.iter().take(magic.len() - head.len()));
                    if head.len() == magic.len() && head != magic { return Err(SyncError::Failed); }
                }
                out.write_all(&chunk).await.map_err(|_| SyncError::Disk)?;
                bytes += chunk.len() as u64;
            }
            if head != magic { return Err(SyncError::Failed); }
            out.sync_all().await.map_err(|_| SyncError::Disk)
        }.await;
        drop(out);
        let done = match written {
            Ok(()) => tokio::fs::rename(&part, path).await.map_err(|_| SyncError::Disk),
            Err(e) => Err(e),
        };
        if let Err(e) = done {
            let _ = tokio::fs::remove_file(&part).await;
            return Err(e);
        }
        Ok(Download::Saved { bytes })
    }

    /// Ends the code session on the server. Best effort: the app forgets the token whatever the answer.
    pub async fn sign_out(&self, desk: &str) -> Result<(), SyncError> {
        let (s, _) = self.send(self.http.delete(self.url("session")).header("authorization", format!("Desk {desk}"))).await?;
        if s == 204 { Ok(()) } else { Err(SyncError::Failed) }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::sync::mpsc;

    /// A one-request server: answers `reply` and hands back the request it received.
    fn serve_once(status: &str, body: &'static str) -> (String, mpsc::Receiver<String>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let (tx, rx) = mpsc::channel();
        let status = status.to_string();
        std::thread::spawn(move || {
            let (mut s, _) = listener.accept().unwrap();
            let mut buf = [0u8; 8192];
            let n = s.read(&mut buf).unwrap();
            tx.send(String::from_utf8_lossy(&buf[..n]).to_string()).unwrap();
            let reply = format!("HTTP/1.1 {status}\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}", body.len());
            s.write_all(reply.as_bytes()).unwrap();
        });
        (format!("http://{addr}"), rx)
    }

    /// A one-request server answering a file with `content_type`.
    fn serve_file(content_type: &'static str, body: &'static [u8]) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        std::thread::spawn(move || {
            let (mut s, _) = listener.accept().unwrap();
            let mut buf = [0u8; 8192];
            let _ = s.read(&mut buf).unwrap();
            let head = format!("HTTP/1.1 200 OK\r\ncontent-type: {content_type}\r\ncontent-length: {}\r\nconnection: close\r\n\r\n", body.len());
            s.write_all(head.as_bytes()).unwrap();
            s.write_all(body).unwrap();
        });
        format!("http://{addr}")
    }

    #[tokio::test]
    async fn downloads_write_the_file_only_when_complete_and_genuine() {
        let dir = std::env::temp_dir().join(format!("med-dl-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let body = serde_json::json!({ "password": "a long password" });
        // A real backup: saved under its name, no ".part" left.
        let path = dir.join("med-backup.medbak");
        let base = serve_file("application/octet-stream", b"MEDBAK\x01encrypted");
        let r = Gateway::new(&base).unwrap().online_download("d", "k", "backup", &body, Some("h.p.s"), &path, b"MEDBAK").await.unwrap();
        assert_eq!(r, Download::Saved { bytes: 16 });
        assert_eq!(std::fs::read(&path).unwrap(), b"MEDBAK\x01encrypted");
        assert!(!path.with_extension("part").exists());
        // Anything that is not a backup file is refused and leaves nothing behind.
        let bad = dir.join("other.medbak");
        let base = serve_file("application/octet-stream", b"<html>not a backup</html>");
        let e = Gateway::new(&base).unwrap().online_download("d", "k", "backup", &body, None, &bad, b"MEDBAK").await.unwrap_err();
        assert_eq!(e, SyncError::Failed);
        assert!(!bad.exists() && !bad.with_extension("part").exists());
        // A refusal in JSON comes back as the section's answer, with no file.
        let none = dir.join("none.medbak");
        let base = serve_file("application/json", br#"{"status":"error","code":"wait"}"#);
        let r = Gateway::new(&base).unwrap().online_download("d", "k", "backup", &body, None, &none, b"MEDBAK").await.unwrap();
        assert_eq!(r, Download::Answer(serde_json::json!({ "status": "error", "code": "wait" })));
        assert!(!none.exists());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn maps_refusals() {
        assert_eq!(error_from(401, r#"{"error":"wrong"}"#), SyncError::Wrong);
        assert_eq!(error_from(423, r#"{"error":"locked","until":"2026-12-04T10:00:00.000Z"}"#), SyncError::Locked { until: "2026-12-04T10:00:00.000Z".into() });
        assert_eq!(error_from(423, r#"{"error":"device_locked"}"#), SyncError::DeviceLocked);
        assert_eq!(error_from(403, r#"{"error":"new_pin"}"#), SyncError::NewPin);
        assert_eq!(error_from(429, "not json"), SyncError::Throttled);
        assert_eq!(error_from(401, r#"{"error":"invalid"}"#), SyncError::Invalid);
        assert_eq!(error_from(500, "<html>"), SyncError::Failed);
        assert_eq!(error_from(400, r#"{"error":"something new"}"#), SyncError::Failed);
    }

    #[test]
    fn reads_codes_as_people_type_them() {
        assert_eq!(normalize_code("abcde-fghjk").as_deref(), Some("ABCDEFGHJK"));
        assert_eq!(normalize_code(" 23456 789AB "), Some("23456789AB".into()));
        assert_eq!(normalize_code("ABCDEFGHI0"), None);
        assert_eq!(normalize_code("ABC"), None);
        assert!(valid_pin("482915") && !valid_pin("48291") && !valid_pin("48291a"));
    }

    #[test]
    fn online_sections_are_plain_words() {
        assert!(valid_section("billing") && !valid_section("../events") && !valid_section("b") && !valid_section("Billing"));
        assert!(valid_key("amount") && valid_key("visit_limit") && !valid_key("1a") && !valid_key("a-b") && !valid_key(""));
    }

    #[tokio::test]
    async fn reads_an_online_section_with_both_tokens() {
        let (base, seen) = serve_once("200 OK", r#"{"branch":{"id":"b1","name":"Main"}}"#);
        let (dev, desk) = ("a".repeat(64), "b".repeat(64));
        let q = vec![("v".to_string(), "invoices".to_string())];
        let r = Gateway::new(&base).unwrap().online_read(&dev, &desk, "billing", &q, None).await.unwrap();
        assert_eq!(r["branch"]["name"], "Main");
        let req = seen.recv().unwrap();
        assert!(req.starts_with("GET /api/sync/v1/online/billing?v=invoices "));
        assert!(req.contains(&format!("authorization: Desk {desk}")) && req.contains(&dev));
        let bad = Gateway::new("http://127.0.0.1:9").unwrap();
        assert_eq!(bad.online_write(&dev, &desk, "billing", &serde_json::json!({ "a": { "b": 1 } }), None).await, Err(SyncError::Format));
        assert_eq!(bad.online_read(&dev, &desk, "../x", &[], None).await, Err(SyncError::Format));
    }

    #[tokio::test]
    async fn account_steps_carry_the_account_header_and_check_the_tokens() {
        let (dev, desk) = ("a".repeat(64), "b".repeat(64));
        let (base, seen) = serve_once("200 OK", r#"{"step":"challenge","tokens":{"accessToken":"h.p.s","refreshToken":"r1234567","expiresAt":1}}"#);
        let r = Gateway::new(&base).unwrap().account(&dev, &desk, &serde_json::json!({ "op": "signin", "email": "a@b.co", "password": "x" }), None).await.unwrap();
        assert!(matches!(r, AccountStep::Challenge { ref tokens } if tokens.access_token == "h.p.s"));
        assert!(!seen.recv().unwrap().contains("x-med-account"));
        let (base, seen) = serve_once("200 OK", r#"{"step":"ok","tokens":{"accessToken":"h.p.s2","refreshToken":"r1234567","expiresAt":1},"name":"Rana"}"#);
        let r = Gateway::new(&base).unwrap().account(&dev, &desk, &serde_json::json!({ "op": "verify", "code": "123456" }), Some("h.p.s")).await.unwrap();
        assert!(matches!(r, AccountStep::Ready { ref name, .. } if name == "Rana"));
        assert!(seen.recv().unwrap().contains("x-med-account: h.p.s"));
        let (base, _seen) = serve_once("200 OK", r#"{"step":"ok","tokens":{"accessToken":"not a jwt","refreshToken":"r1234567","expiresAt":1}}"#);
        assert_eq!(Gateway::new(&base).unwrap().account(&dev, &desk, &serde_json::json!({ "op": "refresh", "refresh": "r1234567" }), None).await, Err(SyncError::Failed));
        let (base, _seen) = serve_once("403 Forbidden", r#"{"error":"other_person"}"#);
        assert_eq!(Gateway::new(&base).unwrap().account(&dev, &desk, &serde_json::json!({ "op": "signin" }), None).await, Err(SyncError::OtherPerson));
        let (base, _seen) = serve_once("401 Unauthorized", r#"{"error":"account"}"#);
        assert_eq!(Gateway::new(&base).unwrap().online_read(&dev, &desk, "staff", &[], Some("h.p.s")).await, Err(SyncError::Account));
    }

    #[test]
    fn refuses_plain_http_except_loopback() {
        assert!(Gateway::new("http://medflow.example").is_err());
        assert!(Gateway::new("https://medflow.example/").is_ok());
        assert!(Gateway::new("http://127.0.0.1:9").is_ok());
    }

    #[tokio::test]
    async fn sends_the_device_token_in_its_header_and_reads_the_roster() {
        let (base, seen) = serve_once("200 OK", r#"{"hospital":"H","device":"Reception 1","staff":[{"id":"u1","name":"Rima"}]}"#);
        let dev = "a".repeat(64);
        let r = Gateway::new(&base).unwrap().roster(&dev).await.unwrap();
        assert_eq!(r.staff, vec![Staff { id: "u1".into(), name: "Rima".into() }]);
        let req = seen.recv().unwrap().to_lowercase();
        assert!(req.starts_with("get /api/sync/v1/roster "));
        assert!(req.contains(&format!("x-med-device: {dev}")));
    }

    #[tokio::test]
    async fn an_unlinked_device_reads_as_device() {
        let (base, _seen) = serve_once("401 Unauthorized", r#"{"error":"invalid"}"#);
        assert_eq!(Gateway::new(&base).unwrap().roster(&"a".repeat(64)).await, Err(SyncError::Device));
    }

    #[tokio::test]
    async fn pairing_refuses_an_answer_without_a_proper_token() {
        let (base, _seen) = serve_once("200 OK", r#"{"token":"short","hospital":"H","device":"D"}"#);
        assert_eq!(Gateway::new(&base).unwrap().pair("ABCDEFGHJK").await, Err(SyncError::Failed));
    }

    #[tokio::test]
    async fn sends_events_with_both_tokens_and_reads_the_answer() {
        let (base, seen) = serve_once("200 OK", r#"{"results":[{"id":"e1","ok":true,"status":"applied","caseId":null,"confidence":"high","message":null}],"serverTime":"2026-12-04T19:00:00.000Z"}"#);
        let (dev, desk) = ("a".repeat(64), "b".repeat(64));
        let r = Gateway::new(&base).unwrap().send_events(&dev, &desk, &[serde_json::json!({ "id": "e1" })]).await.unwrap();
        assert_eq!(r.results.len(), 1);
        assert_eq!(r.server_time, "2026-12-04T19:00:00.000Z");
        let req = seen.recv().unwrap().to_lowercase();
        assert!(req.starts_with("post /api/sync/v1/events "));
        assert!(req.contains(&format!("authorization: desk {desk}")) && req.contains(&format!("x-med-device: {dev}")));
        assert!(req.contains(r#"{"events":[{"id":"e1"}]}"#));
    }

    #[tokio::test]
    async fn a_refused_session_while_sending_reads_as_ended() {
        let (base, _seen) = serve_once("401 Unauthorized", r#"{"error":"invalid"}"#);
        let r = Gateway::new(&base).unwrap().send_events(&"a".repeat(64), &"b".repeat(64), &[1]).await;
        assert_eq!(r, Err(SyncError::Ended));
    }

    #[tokio::test]
    async fn reads_the_downtime_copy_with_both_tokens() {
        let (base, seen) = serve_once("200 OK", r#"{"snapshot":{"v":1,"user":{"id":"u1","name":"A"},"branches":[],"patients":{}}}"#);
        let (dev, desk) = ("a".repeat(64), "b".repeat(64));
        let snap = Gateway::new(&base).unwrap().snapshot(&dev, &desk).await.unwrap();
        assert_eq!(snap["user"]["id"], "u1");
        let req = seen.recv().unwrap().to_lowercase();
        assert!(req.starts_with("get /api/sync/v1/snapshot "));
        assert!(req.contains(&format!("authorization: desk {desk}")) && req.contains(&format!("x-med-device: {dev}")));
    }

    #[tokio::test]
    async fn refuses_a_copy_of_another_shape_and_reads_no_access() {
        let (base, _s) = serve_once("200 OK", r#"{"snapshot":{"v":2,"user":{"id":"u1"},"branches":[],"patients":{}}}"#);
        assert_eq!(Gateway::new(&base).unwrap().snapshot(&"a".repeat(64), &"b".repeat(64)).await, Err(SyncError::Failed));
        let (base, _s) = serve_once("403 Forbidden", r#"{"error":"no_access"}"#);
        assert_eq!(Gateway::new(&base).unwrap().snapshot(&"a".repeat(64), &"b".repeat(64)).await, Err(SyncError::NoAccess));
    }

    #[tokio::test]
    async fn nothing_listening_is_offline() {
        let port = TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port();
        let g = Gateway::new(&format!("http://127.0.0.1:{port}")).unwrap();
        assert_eq!(g.roster(&"a".repeat(64)).await, Err(SyncError::Offline));
    }
}
