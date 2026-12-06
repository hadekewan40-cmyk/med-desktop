//! Devices of ONE hospital share what they recorded offline over the hospital's own network (plan, phase 4), so a nurse on the
//! ward computer sees the vitals another computer recorded while the internet was down.
//!
//! - Every device gets the hospital's LAN keys with its downtime copy (apps/hospital/src/server/lan-key.ts: one per week, the
//!   current and the previous). Only devices with a key of the same hospital can find each other or read anything.
//! - Finding: a small UDP broadcast every few seconds on the local network: "MEDLAN1", the week, a tag of the hospital (an HMAC of
//!   the key, so the hospital is not named), this device's random id and its TCP port, and an HMAC over all of it.
//! - Asking: TCP to a peer; every message is a frame (4-byte length, 12-byte random nonce, ChaCha20-Poly1305 ciphertext of JSON),
//!   with the week and the direction as associated data, so a reply cannot be replayed as a request.
//! - A device serves only the events recorded ON IT (never relays others'), and only for 72 hours. Each device still sends its own
//!   events to the hospital itself; peers only show them. Nothing a peer sends is ever sent on to the hospital by another device.

use chacha20poly1305::aead::{Aead, KeyInit, Payload};
use chacha20poly1305::{ChaCha20Poly1305, Key, Nonce};
use hmac::{Hmac, Mac};
use serde::{Deserialize, Serialize};
use sha2_10::Sha256;

pub const DISCOVERY_PORT: u16 = 47800;
pub const MAGIC: &[u8; 7] = b"MEDLAN1";
/// Largest frame accepted from a peer (200 events of up to 20 KB fit well under it).
pub const MAX_FRAME: usize = 8 * 1024 * 1024;
const ANNOUNCE_LEN: usize = 7 + 4 + 16 + 16 + 2 + 32;

/// One week's LAN key of the hospital.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LanKey {
    pub week: u32,
    /// 32 bytes, hex.
    pub key: String,
}

impl LanKey {
    pub fn bytes(&self) -> Option<[u8; 32]> {
        let h = self.key.as_bytes();
        if h.len() != 64 {
            return None;
        }
        let mut out = [0u8; 32];
        for (i, b) in out.iter_mut().enumerate() {
            *b = u8::from_str_radix(std::str::from_utf8(&h[i * 2..i * 2 + 2]).ok()?, 16).ok()?;
        }
        Some(out)
    }
}

fn hmac(key: &[u8; 32], parts: &[&[u8]]) -> [u8; 32] {
    let mut m = <Hmac<Sha256> as Mac>::new_from_slice(key).expect("any key length");
    for p in parts {
        m.update(p);
    }
    m.finalize().into_bytes().into()
}

/// The hospital's tag in announcements: who shares this key, without naming the hospital.
pub fn tag(key: &[u8; 32]) -> [u8; 16] {
    let h = hmac(key, &[b"med-lan-tag"]);
    let mut t = [0u8; 16];
    t.copy_from_slice(&h[..16]);
    t
}

/// A device's announcement on the network.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Announce {
    pub week: u32,
    pub device: [u8; 16],
    pub port: u16,
}

pub fn announce(key: &LanKey, device: &[u8; 16], port: u16) -> Option<Vec<u8>> {
    let k = key.bytes()?;
    let mut out = Vec::with_capacity(ANNOUNCE_LEN);
    out.extend_from_slice(MAGIC);
    out.extend_from_slice(&key.week.to_be_bytes());
    out.extend_from_slice(&tag(&k));
    out.extend_from_slice(device);
    out.extend_from_slice(&port.to_be_bytes());
    let mac = hmac(&k, &[&out]);
    out.extend_from_slice(&mac);
    Some(out)
}

/// Reads an announcement made with one of `keys` (same hospital); anything else, including a wrong HMAC, is `None`.
pub fn read_announce(packet: &[u8], keys: &[LanKey]) -> Option<Announce> {
    if packet.len() != ANNOUNCE_LEN || &packet[..7] != MAGIC {
        return None;
    }
    let week = u32::from_be_bytes(packet[7..11].try_into().ok()?);
    let key = keys.iter().find(|k| k.week == week)?.bytes()?;
    if packet[11..27] != tag(&key) {
        return None;
    }
    let mut m = <Hmac<Sha256> as Mac>::new_from_slice(&key).ok()?;
    m.update(&packet[..ANNOUNCE_LEN - 32]);
    m.verify_slice(&packet[ANNOUNCE_LEN - 32..]).ok()?;
    let mut device = [0u8; 16];
    device.copy_from_slice(&packet[27..43]);
    let port = u16::from_be_bytes(packet[43..45].try_into().ok()?);
    Some(Announce { week, device, port })
}

/// A private-network address (10.x, 172.16-31.x, 192.168.x, link-local, loopback, IPv6 unique-local): the only kind a device
/// answers or asks.
pub fn local(ip: std::net::IpAddr) -> bool {
    match ip {
        std::net::IpAddr::V4(v) => v.is_private() || v.is_link_local() || v.is_loopback(),
        std::net::IpAddr::V6(v) => v.is_loopback() || (v.segments()[0] & 0xfe00) == 0xfc00 || (v.segments()[0] & 0xffc0) == 0xfe80,
    }
}

/// Which way a frame goes: part of what is authenticated, so a reply cannot pass for a request.
#[derive(Clone, Copy)]
pub enum Dir {
    Ask,
    Answer,
}

fn aad(week: u32, dir: Dir) -> Vec<u8> {
    let mut a = b"medlan1-".to_vec();
    a.extend_from_slice(&week.to_be_bytes());
    a.push(match dir { Dir::Ask => b'q', Dir::Answer => b'a' });
    a
}

/// Encrypts one message: week (4 bytes) + nonce (12) + ciphertext. The caller writes it with a 4-byte length in front.
pub fn seal(key: &LanKey, dir: Dir, plain: &[u8]) -> Option<Vec<u8>> {
    let k = key.bytes()?;
    let mut n = [0u8; 12];
    getrandom::fill(&mut n).ok()?;
    let c = ChaCha20Poly1305::new(Key::from_slice(&k)).encrypt(Nonce::from_slice(&n), Payload { msg: plain, aad: &aad(key.week, dir) }).ok()?;
    let mut out = key.week.to_be_bytes().to_vec();
    out.extend_from_slice(&n);
    out.extend_from_slice(&c);
    Some(out)
}

/// Opens a message sealed with one of `keys`. Wrong key, wrong direction or any changed byte is `None`.
pub fn open(keys: &[LanKey], dir: Dir, sealed: &[u8]) -> Option<(u32, Vec<u8>)> {
    if sealed.len() < 4 + 12 + 16 {
        return None;
    }
    let week = u32::from_be_bytes(sealed[..4].try_into().ok()?);
    let key = keys.iter().find(|k| k.week == week)?;
    let k = key.bytes()?;
    let plain = ChaCha20Poly1305::new(Key::from_slice(&k))
        .decrypt(Nonce::from_slice(&sealed[4..16]), Payload { msg: &sealed[16..], aad: &aad(week, dir) })
        .ok()?;
    Some((week, plain))
}

/// What one device asks another: its events recorded after `since` (the peer's own sequence number).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Ask {
    pub since: i64,
    /// The asking device, so a device never asks itself.
    pub device: String,
}

/// One event as a peer shares it: what was recorded, about whom, by whom and when. Never a token.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PeerEvent {
    pub seq: i64,
    pub id: String,
    pub kind: String,
    pub subject: String,
    pub payload: serde_json::Value,
    pub person: String,
    pub person_name: String,
    pub device_time: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AnswerBody {
    pub device: String,
    pub device_name: String,
    pub events: Vec<PeerEvent>,
}

/// Reads one length-prefixed frame (at most MAX_FRAME bytes).
pub async fn read_frame<R: tokio::io::AsyncRead + Unpin>(r: &mut R) -> std::io::Result<Vec<u8>> {
    use tokio::io::AsyncReadExt;
    let mut len = [0u8; 4];
    r.read_exact(&mut len).await?;
    let n = u32::from_be_bytes(len) as usize;
    if n > MAX_FRAME {
        return Err(std::io::Error::new(std::io::ErrorKind::InvalidData, "frame too large"));
    }
    let mut buf = vec![0u8; n];
    r.read_exact(&mut buf).await?;
    Ok(buf)
}

pub async fn write_frame<W: tokio::io::AsyncWrite + Unpin>(w: &mut W, body: &[u8]) -> std::io::Result<()> {
    use tokio::io::AsyncWriteExt;
    if body.len() > MAX_FRAME {
        return Err(std::io::Error::new(std::io::ErrorKind::InvalidData, "frame too large"));
    }
    w.write_all(&(body.len() as u32).to_be_bytes()).await?;
    w.write_all(body).await?;
    w.flush().await
}

/// Asks one peer for its events after `since`, within `wait`. Any failure is `None` (the next round tries again).
pub async fn ask_peer(addr: std::net::SocketAddr, keys: &[LanKey], ask: &Ask, wait: std::time::Duration) -> Option<AnswerBody> {
    let key = keys.first()?;
    let run = async {
        let mut s = tokio::net::TcpStream::connect(addr).await.ok()?;
        let body = seal(key, Dir::Ask, &serde_json::to_vec(ask).ok()?)?;
        write_frame(&mut s, &body).await.ok()?;
        let reply = read_frame(&mut s).await.ok()?;
        let (_, plain) = open(keys, Dir::Answer, &reply)?;
        serde_json::from_slice::<AnswerBody>(&plain).ok()
    };
    tokio::time::timeout(wait, run).await.ok().flatten()
}

/// Answers one peer's question on an accepted connection with `answer(ask)`. Refuses anything not sealed with a key of this
/// hospital; the reply is sealed with the same week's key.
pub async fn serve_one<F>(mut s: tokio::net::TcpStream, keys: &[LanKey], answer: F) -> Option<()>
where
    F: FnOnce(Ask) -> Option<AnswerBody>,
{
    let run = async {
        let req = read_frame(&mut s).await.ok()?;
        let (week, plain) = open(keys, Dir::Ask, &req)?;
        let ask: Ask = serde_json::from_slice(&plain).ok()?;
        let body = answer(ask)?;
        let key = keys.iter().find(|k| k.week == week)?;
        let sealed = seal(key, Dir::Answer, &serde_json::to_vec(&body).ok()?)?;
        write_frame(&mut s, &sealed).await.ok()
    };
    tokio::time::timeout(std::time::Duration::from_secs(10), run).await.ok().flatten()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn key(week: u32, b: u8) -> LanKey {
        LanKey { week, key: format!("{b:02x}").repeat(32) }
    }

    #[test]
    fn answers_only_private_networks() {
        assert!(local("192.168.1.20".parse().unwrap()));
        assert!(local("10.0.0.5".parse().unwrap()));
        assert!(local("172.20.1.1".parse().unwrap()));
        assert!(local("169.254.3.4".parse().unwrap()));
        assert!(!local("8.8.8.8".parse().unwrap()));
        assert!(!local("172.32.0.1".parse().unwrap()));
        assert!(local("fe80::1".parse().unwrap()));
        assert!(!local("2001:db8::1".parse().unwrap()));
    }

    #[test]
    fn announcements_are_read_only_with_the_same_hospitals_key() {
        let k = key(2918, 7);
        let dev = [9u8; 16];
        let p = announce(&k, &dev, 50123).unwrap();
        assert_eq!(read_announce(&p, &[key(2917, 1), k.clone()]), Some(Announce { week: 2918, device: dev, port: 50123 }));
        assert_eq!(read_announce(&p, &[key(2918, 8)]), None);
        let mut bad = p.clone();
        bad[44] ^= 1;
        assert_eq!(read_announce(&bad, &[k.clone()]), None);
        assert_eq!(read_announce(&p[..10], &[k]), None);
    }

    #[test]
    fn sealed_messages_need_the_key_and_the_right_direction() {
        let k = key(2918, 7);
        let s = seal(&k, Dir::Ask, b"{\"since\":0}").unwrap();
        assert_eq!(open(&[k.clone()], Dir::Ask, &s), Some((2918, b"{\"since\":0}".to_vec())));
        assert_eq!(open(&[k.clone()], Dir::Answer, &s), None);
        assert_eq!(open(&[key(2918, 8)], Dir::Ask, &s), None);
        let mut bad = s.clone();
        let last = bad.len() - 1;
        bad[last] ^= 1;
        assert_eq!(open(&[k], Dir::Ask, &bad), None);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_peer_answers_over_tcp_only_to_the_same_hospital() {
        let keys = vec![key(2918, 7)];
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let k2 = keys.clone();
        tokio::spawn(async move {
            for _ in 0..2 {
                let (s, _) = listener.accept().await.unwrap();
                let k = k2.clone();
                serve_one(s, &k, |ask| Some(AnswerBody { device: "b".into(), device_name: "Ward 2".into(), events: vec![PeerEvent {
                    seq: ask.since + 1, id: "e1".into(), kind: "vitals".into(), subject: "enc".into(), payload: serde_json::json!({"pulse": 80}),
                    person: "p".into(), person_name: "Sara".into(), device_time: "2026-12-06T08:00:00Z".into() }] })).await;
            }
        });
        let wait = std::time::Duration::from_secs(5);
        let got = ask_peer(addr, &keys, &Ask { since: 4, device: "a".into() }, wait).await.unwrap();
        assert_eq!(got.events[0].seq, 5);
        assert_eq!(got.device_name, "Ward 2");
        // Another hospital's key gets nothing.
        assert!(ask_peer(addr, &[key(2918, 8)], &Ask { since: 0, device: "a".into() }, wait).await.is_none());
    }
}
