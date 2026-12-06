//! What other computers of the same hospital recorded while the internet was down, read from them over the hospital's own network
//! (med-sync `lan`). A COPY to look at, never a record of this computer: these rows are never sent to the hospital from here (each
//! computer sends its own events), and they are dropped after 72 hours.

use super::*;

/// How long a peer's records are kept and shown, and how far back this computer shares its own: the same 72 hours as the copy.
pub const PEER_TTL_MS: i64 = 72 * 3_600_000;
/// The most events handed to a peer in one answer (it asks again for the rest).
pub const SHARE_BATCH: usize = 200;

/// One event as computers of the hospital share it (the same fields as med-sync `lan::PeerEvent`). Never a token.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SharedEvent {
    pub seq: i64,
    pub id: String,
    pub kind: String,
    pub subject: String,
    pub payload: serde_json::Value,
    pub person: String,
    pub person_name: String,
    pub device_time: String,
}

/// A record from another computer, as the screens show it.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PeerRecord {
    pub id: String,
    pub kind: String,
    pub subject: String,
    pub payload: serde_json::Value,
    pub person_name: String,
    pub device_name: String,
    pub device_time: String,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PeerDevice {
    pub name: String,
    pub records: i64,
    pub seen_at: String,
}

pub(crate) const PEER_SCHEMA: &str = r#"
create table if not exists peers (
  device  text primary key,
  name    text not null,
  last_seq integer not null default 0,
  seen_at integer not null
);
create table if not exists peer_events (
  id          text primary key,
  device      text not null references peers (device) on delete cascade,
  seq         integer not null,
  kind        text not null,
  subject     text not null,
  payload     text not null,
  person      text not null,
  person_name text not null,
  device_time text not null,
  got_at      integer not null
);
create index if not exists peer_events_subject on peer_events (subject);
"#;

fn clean_name(s: &str) -> String {
    s.chars().filter(|c| !c.is_control()).take(120).collect()
}

impl Store {
    /// This computer's random id on the hospital network (made once, never tied to the hospital's device token).
    pub fn lan_device(&self) -> Result<String> {
        let v: Option<String> = self.db.query_row("select value from meta where key = 'lan_device'", [], |r| r.get(0)).optional()?;
        if let Some(v) = v.filter(|v| v.len() == 32) {
            return Ok(v);
        }
        let mut b = [0u8; 16];
        getrandom::fill(&mut b).map_err(|_| StoreError::Invalid("random"))?;
        let id: String = b.iter().map(|x| format!("{x:02x}")).collect();
        self.db.execute("insert into meta (key, value) values ('lan_device', ?1) on conflict (key) do update set value = excluded.value", [&id])?;
        Ok(id)
    }

    /// Keeps the hospital's LAN keys (JSON, as the gateway sent them with the copy), replacing the last ones.
    pub fn set_lan_keys(&self, json: &str) -> Result<()> {
        self.db.execute("insert into meta (key, value) values ('lan_keys', ?1) on conflict (key) do update set value = excluded.value", [json])?;
        Ok(())
    }

    pub fn lan_keys(&self) -> Result<Option<String>> {
        Ok(self.db.query_row("select value from meta where key = 'lan_keys'", [], |r| r.get(0)).optional()?)
    }

    /// Events recorded ON THIS computer after `since` and in the last 72 hours, oldest first, at most `SHARE_BATCH`, with the
    /// author's name when this computer knows it. Never a peer's events (a computer does not relay others').
    pub fn own_events_since(&self, since: i64, now_ms: i64) -> Result<Vec<SharedEvent>> {
        let mut st = self.db.prepare(
            "select e.seq, e.id, e.kind, e.subject, e.payload, e.person, e.device_time,
                    coalesce((select name from offline_people p where p.person = e.person),
                             (select name from offline_accounts a where a.person = e.person limit 1), '')
               from events e where e.seq > ?1 and e.recorded_at >= ?2 order by e.seq limit ?3",
        )?;
        let rows = st.query_map(params![since, now_ms - PEER_TTL_MS, SHARE_BATCH as i64], |r| {
            let payload: String = r.get(4)?;
            Ok(SharedEvent {
                seq: r.get(0)?,
                id: r.get(1)?,
                kind: r.get(2)?,
                subject: r.get(3)?,
                payload: serde_json::from_str(&payload).unwrap_or(serde_json::Value::Null),
                person: r.get(5)?,
                device_time: r.get(6)?,
                person_name: r.get(7)?,
            })
        })?;
        Ok(rows.collect::<std::result::Result<_, _>>()?)
    }

    /// The last sequence number read from `device` (0 when never).
    pub fn peer_cursor(&self, device: &str) -> Result<i64> {
        Ok(self.db.query_row("select last_seq from peers where device = ?1", [device], |r| r.get(0)).optional()?.unwrap_or(0))
    }

    /// Keeps what `device` answered. Anything malformed (unknown kind, bad ids, a large payload) is skipped, and an event that is
    /// this computer's own is never kept twice. Answers how many new records were kept.
    pub fn add_peer_events(&mut self, device: &str, device_name: &str, events: &[SharedEvent], now_ms: i64) -> Result<usize> {
        if device.len() != 32 || !device.bytes().all(|b| b.is_ascii_hexdigit()) || device == self.lan_device()? {
            return Err(StoreError::Invalid("device"));
        }
        let tx = self.db.transaction()?;
        tx.execute(
            "insert into peers (device, name, seen_at) values (?1, ?2, ?3)
             on conflict (device) do update set name = excluded.name, seen_at = excluded.seen_at",
            params![device, clean_name(device_name), now_ms],
        )?;
        let mut kept = 0;
        let mut top = 0i64;
        for e in events {
            top = top.max(e.seq);
            let text = e.payload.to_string();
            let ok = KINDS.contains(&e.kind.as_str())
                && uuid::Uuid::parse_str(&e.id).is_ok()
                && uuid::Uuid::parse_str(&e.subject).is_ok()
                && uuid::Uuid::parse_str(&e.person).is_ok()
                && e.payload.is_object()
                && text.len() <= MAX_PAYLOAD
                && parse_iso_ms(&e.device_time).is_some_and(|t| now_ms - t <= PEER_TTL_MS);
            if !ok {
                continue;
            }
            kept += tx.execute(
                "insert into peer_events (id, device, seq, kind, subject, payload, person, person_name, device_time, got_at)
                 select ?1,?2,?3,?4,?5,?6,?7,?8,?9,?10 where not exists (select 1 from events where id = ?1)
                 on conflict (id) do nothing",
                params![e.id, device, e.seq, e.kind, e.subject, text, e.person, clean_name(&e.person_name), e.device_time, now_ms],
            )?;
        }
        tx.execute("update peers set last_seq = max(last_seq, ?2) where device = ?1", params![device, top])?;
        tx.commit()?;
        Ok(kept)
    }

    /// Drops peers' records older than 72 hours, and peers not heard from in that time.
    pub fn prune_peers(&self, now_ms: i64) -> Result<()> {
        let cutoff = now_ms - PEER_TTL_MS;
        self.db.execute("delete from peer_events where got_at < ?1", [cutoff])?;
        self.db.execute("delete from peers where seen_at < ?1", [cutoff])?;
        Ok(())
    }

    /// What other computers recorded in the last 72 hours, newest first, at most 1000.
    pub fn peer_records(&self, now_ms: i64) -> Result<Vec<PeerRecord>> {
        let mut st = self.db.prepare(
            "select e.id, e.kind, e.subject, e.payload, e.person_name, p.name, e.device_time
               from peer_events e join peers p using (device) where e.got_at >= ?1 order by e.device_time desc limit 1000",
        )?;
        let rows = st.query_map([now_ms - PEER_TTL_MS], |r| {
            let payload: String = r.get(3)?;
            Ok(PeerRecord {
                id: r.get(0)?,
                kind: r.get(1)?,
                subject: r.get(2)?,
                payload: serde_json::from_str(&payload).unwrap_or(serde_json::Value::Null),
                person_name: r.get(4)?,
                device_name: r.get(5)?,
                device_time: r.get(6)?,
            })
        })?;
        Ok(rows.collect::<std::result::Result<_, _>>()?)
    }

    /// The computers heard from, with how many of their records are kept here.
    pub fn peer_devices(&self, now_ms: i64) -> Result<Vec<PeerDevice>> {
        let mut st = self.db.prepare(
            "select p.name, (select count(*) from peer_events e where e.device = p.device), p.seen_at
               from peers p where p.seen_at >= ?1 order by p.seen_at desc",
        )?;
        let rows = st.query_map([now_ms - PEER_TTL_MS], |r| Ok(PeerDevice { name: r.get(0)?, records: r.get(1)?, seen_at: iso_ms(r.get(2)?) }))?;
        Ok(rows.collect::<std::result::Result<_, _>>()?)
    }
}
