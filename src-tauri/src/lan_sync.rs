//! Phase 4: computers of the same hospital show each other what they recorded while the internet is down, over the hospital's own
//! network (med-sync `lan` for the protocol, med-store `peers` for the copy). Each computer still sends ONLY its own events to the
//! hospital; what it reads from a peer is a copy to look at, kept 72 hours and never sent on.
//! Only addresses of a private network are answered or asked (10.x, 172.16-31.x, 192.168.x, link-local), and only computers holding
//! this week's key of the same hospital (it comes with the downtime copy) can find or read anything.

use crate::{device_info, lock, now_ms, AppState};
use med_store::{PeerDevice, PeerRecord, SharedEvent};
use med_sync::lan::{self, local, AnswerBody, Ask, LanKey, PeerEvent};
use med_sync::SyncError;
use serde::Serialize;
use std::collections::HashMap;
use std::net::{Ipv4Addr, SocketAddr};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{Manager, State};

const ANNOUNCE_EVERY: Duration = Duration::from_secs(5);
const ASK_EVERY: Duration = Duration::from_secs(15);
/// A peer not heard from for this long is not asked any more.
const PEER_GONE_MS: i64 = 60_000;

#[derive(Default)]
pub struct Lan {
    keys: Vec<LanKey>,
    device: [u8; 16],
    port: u16,
    peers: HashMap<[u8; 16], (SocketAddr, i64)>,
}

pub fn new_state() -> Mutex<Lan> {
    Mutex::new(Lan::default())
}

fn hex(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}

fn unhex16(s: &str) -> Option<[u8; 16]> {
    if s.len() != 32 || !s.is_ascii() {
        return None;
    }
    let mut out = [0u8; 16];
    for (i, b) in out.iter_mut().enumerate() {
        *b = u8::from_str_radix(&s[i * 2..i * 2 + 2], 16).ok()?;
    }
    Some(out)
}

/// Keeps the keys that came with a fresh downtime copy (in the encrypted database too, for the next start without internet).
pub fn save_keys(state: &AppState, keys: Vec<LanKey>) {
    if keys.is_empty() {
        return;
    }
    if let Ok(store) = lock(&state.store).as_ref() {
        if let Ok(text) = serde_json::to_string(&keys) {
            let _ = store.set_lan_keys(&text);
        }
    }
    lock(&state.lan).keys = keys;
}

fn to_peer(e: SharedEvent) -> Option<PeerEvent> {
    serde_json::from_value(serde_json::to_value(e).ok()?).ok()
}

fn to_shared(e: PeerEvent) -> Option<SharedEvent> {
    serde_json::from_value(serde_json::to_value(e).ok()?).ok()
}

/// What this computer answers a peer: its own events after `since` (72 hours at most).
fn answer(app: &tauri::AppHandle, ask: Ask) -> Option<AnswerBody> {
    let state = app.state::<AppState>();
    let me = hex(&lock(&state.lan).device);
    if ask.device == me {
        return None;
    }
    let events = lock(&state.store).as_ref().ok()?.own_events_since(ask.since.max(0), now_ms()).ok()?;
    let name = device_info(app).map(|d| d.device).unwrap_or_default();
    Some(AnswerBody { device: me, device_name: name, events: events.into_iter().filter_map(to_peer).collect() })
}

/// Starts finding, answering and asking peers. Runs for as long as the app; without keys (never online yet) it only waits.
pub fn start(app: tauri::AppHandle) {
    {
        let state = app.state::<AppState>();
        let store = lock(&state.store);
        let Ok(s) = store.as_ref() else { return };
        let device = s.lan_device().ok().and_then(|d| unhex16(&d));
        let keys: Vec<LanKey> = s.lan_keys().ok().flatten().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default();
        drop(store);
        let Some(device) = device else { return };
        let mut lan = lock(&state.lan);
        lan.device = device;
        lan.keys = keys;
    }
    tauri::async_runtime::spawn(serve(app.clone()));
    tauri::async_runtime::spawn(discover(app.clone()));
    tauri::async_runtime::spawn(ask_loop(app));
}

async fn serve(app: tauri::AppHandle) {
    let Ok(listener) = tokio::net::TcpListener::bind((Ipv4Addr::UNSPECIFIED, 0)).await else { return };
    let Ok(addr) = listener.local_addr() else { return };
    lock(&app.state::<AppState>().lan).port = addr.port();
    loop {
        let Ok((stream, from)) = listener.accept().await else {
            tokio::time::sleep(Duration::from_secs(1)).await;
            continue;
        };
        if !local(from.ip()) {
            continue;
        }
        let keys = lock(&app.state::<AppState>().lan).keys.clone();
        if keys.is_empty() {
            continue;
        }
        let app = app.clone();
        tauri::async_runtime::spawn(async move {
            let _ = lan::serve_one(stream, &keys, |ask| answer(&app, ask)).await;
        });
    }
}

async fn discover(app: tauri::AppHandle) {
    // Another program may hold the port; then this computer only answers when asked (peers still find each other by their own
    // announcements), and tries again later.
    let sock = loop {
        match tokio::net::UdpSocket::bind((Ipv4Addr::UNSPECIFIED, lan::DISCOVERY_PORT)).await {
            Ok(s) => break s,
            Err(_) => tokio::time::sleep(Duration::from_secs(60)).await,
        }
    };
    let _ = sock.set_broadcast(true);
    let mut tick = tokio::time::interval(ANNOUNCE_EVERY);
    let mut buf = [0u8; 256];
    loop {
        tokio::select! {
            _ = tick.tick() => {
                let packet = {
                    let state = app.state::<AppState>();
                    let lan = lock(&state.lan);
                    lan.keys.first().filter(|_| lan.port != 0).and_then(|k| lan::announce(k, &lan.device, lan.port))
                };
                if let Some(p) = packet {
                    let _ = sock.send_to(&p, (Ipv4Addr::BROADCAST, lan::DISCOVERY_PORT)).await;
                }
            }
            got = sock.recv_from(&mut buf) => {
                let Ok((n, from)) = got else { continue };
                if !local(from.ip()) {
                    continue;
                }
                let state = app.state::<AppState>();
                let mut lan = lock(&state.lan);
                if let Some(a) = lan::read_announce(&buf[..n], &lan.keys) {
                    if a.device != lan.device && a.port != 0 {
                        lan.peers.insert(a.device, (SocketAddr::new(from.ip(), a.port), now_ms()));
                    }
                }
            }
        }
    }
}

async fn ask_loop(app: tauri::AppHandle) {
    loop {
        tokio::time::sleep(ASK_EVERY).await;
        let state = app.state::<AppState>();
        let (keys, me, peers) = {
            let mut lan = lock(&state.lan);
            let now = now_ms();
            lan.peers.retain(|_, (_, seen)| now - *seen < PEER_GONE_MS);
            (lan.keys.clone(), hex(&lan.device), lan.peers.iter().map(|(d, (a, _))| (hex(d), *a)).collect::<Vec<_>>())
        };
        if let Ok(s) = lock(&state.store).as_ref() {
            let _ = s.prune_peers(now_ms());
        }
        if keys.is_empty() {
            continue;
        }
        for (device, addr) in peers {
            // Up to 5 batches of 200 per round; the rest next round.
            for _ in 0..5 {
                let Some(since) = lock(&state.store).as_ref().ok().and_then(|s| s.peer_cursor(&device).ok()) else { break };
                let Some(body) = lan::ask_peer(addr, &keys, &Ask { since, device: me.clone() }, Duration::from_secs(10)).await else { break };
                if body.device != device {
                    break;
                }
                let full = body.events.len() >= med_store::SHARE_BATCH;
                let events: Vec<SharedEvent> = body.events.into_iter().filter_map(to_shared).collect();
                let kept = lock(&state.store).as_mut().ok().and_then(|s| s.add_peer_events(&device, &body.device_name, &events, now_ms()).ok());
                if kept.is_none() || !full {
                    break;
                }
            }
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LanStatus {
    /// This computer has the hospital's key (it was online at least once since a week ago).
    active: bool,
    /// Other computers heard on the network right now.
    nearby: usize,
    devices: Vec<PeerDevice>,
}

#[tauri::command]
pub fn lan_status(state: State<'_, AppState>) -> Result<LanStatus, SyncError> {
    let (active, nearby) = {
        let lan = lock(&state.lan);
        (!lan.keys.is_empty(), lan.peers.len())
    };
    let devices = lock(&state.store).as_ref().map_err(|_| SyncError::Failed)?.peer_devices(now_ms()).map_err(|_| SyncError::Failed)?;
    Ok(LanStatus { active, nearby, devices })
}

/// What other computers recorded, for a signed-in person only, and only about patients, visits or orders that person's own downtime
/// copy holds (their role decides what they see, as on the website).
#[tauri::command]
pub fn peer_records(state: State<'_, AppState>) -> Result<Vec<PeerRecord>, SyncError> {
    let user = lock(&state.desk).as_ref().map(|d| d.user.clone()).ok_or(SyncError::Ended)?;
    let store = lock(&state.store);
    let s = store.as_ref().map_err(|_| SyncError::Failed)?;
    let Some((snap, _)) = s.snapshot_for(&user, now_ms()).map_err(|_| SyncError::Failed)? else { return Ok(Vec::new()) };
    let text = snap.to_string();
    let all = s.peer_records(now_ms()).map_err(|_| SyncError::Failed)?;
    Ok(all.into_iter().filter(|r| text.contains(&format!("\"{}\"", r.subject))).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn device_ids_round_trip() {
        let id = [7u8; 16];
        assert_eq!(unhex16(&hex(&id)), Some(id));
        assert_eq!(unhex16("zz"), None);
    }
}
