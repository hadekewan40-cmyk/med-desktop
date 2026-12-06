use super::*;
use serde_json::json;
use std::fs;
use std::path::PathBuf;

const PATIENT: &str = "3f2c1a4e-5b6d-4e7f-8a9b-0c1d2e3f4a5b";
const NURSE: &str = "7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
const NOW: i64 = 1_764_849_600_000; // 2025-12-04T12:00:00.000Z

fn scratch(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("med-store-test-{}-{name}", std::process::id()));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();
    dir.join("med.db")
}

fn vitals() -> serde_json::Value {
    json!({ "systolic": 120, "diastolic": 80, "pulse": 72, "note": "SECRET-MARKER-ward-3" })
}

#[test]
fn the_file_is_encrypted_and_needs_its_key() {
    let path = scratch("cipher");
    let key = new_key();
    {
        let s = Store::open(&path, &key).unwrap();
        s.record("vitals", PATIENT, &vitals(), NURSE, NOW).unwrap();
    }
    // Checkpoint the WAL so everything is in the main file, then look at the raw bytes.
    {
        let s = Store::open(&path, &key).unwrap();
        s.db.execute_batch("pragma wal_checkpoint(truncate);").unwrap();
    }
    let raw = fs::read(&path).unwrap();
    assert!(!raw.starts_with(b"SQLite format 3"), "a plain SQLite header means no encryption");
    assert!(!raw.windows(20).any(|w| w == b"SECRET-MARKER-ward-3"), "the recorded text is readable in the file");
    assert_eq!(Store::open(&path, &new_key()).err(), Some(StoreError::WrongKey));
    assert_eq!(Store::open(&path, &key).unwrap().counts().unwrap().queued, 1);
}

#[test]
fn events_are_never_deleted_or_changed() {
    let path = scratch("append-only");
    let s = Store::open(&path, &new_key()).unwrap();
    let id = s.record("vitals", PATIENT, &vitals(), NURSE, NOW).unwrap();
    assert!(s.db.execute("delete from events where id = ?1", [&id]).is_err());
    assert!(s.db.execute("update events set payload = '{}' where id = ?1", [&id]).is_err());
    assert!(s.db.execute("update events set person = ?2 where id = ?1", [&id, PATIENT]).is_err());
    assert_eq!(s.pending(NURSE, 10).unwrap()[0].payload, vitals());
}

#[test]
fn refuses_what_the_gateway_would_refuse() {
    let s = Store::open(&scratch("refuse"), &new_key()).unwrap();
    assert_eq!(s.record("surgery", PATIENT, &vitals(), NURSE, NOW), Err(StoreError::Invalid("kind")));
    assert_eq!(s.record("vitals", "patient-1", &vitals(), NURSE, NOW), Err(StoreError::Invalid("id")));
    assert_eq!(s.record("vitals", PATIENT, &json!([1, 2]), NURSE, NOW), Err(StoreError::Invalid("payload")));
    let big = json!({ "note": "x".repeat(20_001) });
    assert_eq!(s.record("note", PATIENT, &big, NURSE, NOW), Err(StoreError::Invalid("payload too large")));
    assert_eq!(s.counts().unwrap(), Counts::default());
}

#[test]
fn queue_follows_the_gateway_answers() {
    let mut s = Store::open(&scratch("queue"), &new_key()).unwrap();
    let ids: Vec<String> = (0..5).map(|i| s.record("vitals", PATIENT, &vitals(), NURSE, NOW + i).unwrap()).collect();
    s.set_clock_offset(-1500).unwrap();
    let batch = s.pending(NURSE, 10).unwrap();
    assert_eq!(batch.iter().map(|e| e.id.clone()).collect::<Vec<_>>(), ids, "oldest first");
    assert_eq!(batch[0].clock_offset_ms, Some(-1500));
    assert_eq!(batch[0].device_time, "2025-12-04T12:00:00.000Z");

    let answer: Vec<EventResult> = serde_json::from_value(json!([
        { "id": ids[0], "ok": true, "status": "applied", "caseId": null, "confidence": "high", "message": null },
        { "id": ids[1], "ok": true, "status": "duplicate", "caseId": null, "confidence": "high", "message": null },
        { "id": ids[2], "ok": true, "status": "held", "caseId": "c-1", "confidence": "low", "message": "conflict" },
        { "id": ids[3], "ok": false, "retry": true, "message": "busy" },
        { "id": ids[4], "ok": false, "retry": false, "message": "patient not found" }
    ])).unwrap();
    s.apply_results(&answer).unwrap();
    assert_eq!(s.counts().unwrap(), Counts { queued: 1, sent: 2, held: 1, rejected: 0, failed: 1 });
    assert_eq!(s.pending(NURSE, 10).unwrap()[0].id, ids[3], "only the one to retry is still waiting");

    // A late duplicate answer for an event already sent changes nothing.
    s.apply_results(&answer[4..]).unwrap();
    assert_eq!(s.counts().unwrap().failed, 1);
}

#[test]
fn stops_retrying_after_too_many_tries() {
    let mut s = Store::open(&scratch("retries"), &new_key()).unwrap();
    let id = s.record("note", PATIENT, &json!({ "text": "x" }), NURSE, NOW).unwrap();
    let busy = vec![EventResult::NotDone { id, ok: false, retry: true, message: "busy".into() }];
    for _ in 0..MAX_ATTEMPTS - 1 {
        s.apply_results(&busy).unwrap();
    }
    assert_eq!(s.counts().unwrap().queued, 1);
    s.apply_results(&busy).unwrap();
    assert_eq!(s.counts().unwrap(), Counts { failed: 1, ..Counts::default() });
}

#[test]
fn survives_being_killed_mid_write() {
    // Every record is its own committed transaction in WAL mode with synchronous=full: reopening after a drop keeps all of them.
    let path = scratch("reopen");
    let key = new_key();
    for i in 0..20 {
        let s = Store::open(&path, &key).unwrap();
        s.record("vitals", PATIENT, &vitals(), NURSE, NOW + i).unwrap();
        std::mem::forget(s); // no clean close
    }
    assert_eq!(Store::open(&path, &key).unwrap().counts().unwrap().queued, 20);
}

#[test]
fn keys_round_trip_as_hex() {
    let k = new_key();
    assert_eq!(key_from_hex(&key_to_hex(&k)), Some(k));
    assert_eq!(key_from_hex("zz"), None);
    assert_ne!(new_key(), new_key());
}

#[test]
fn iso_times() {
    assert_eq!(iso_ms(0), "1970-01-01T00:00:00.000Z");
    assert_eq!(iso_ms(951_782_400_123), "2000-02-29T00:00:00.123Z");
    assert_eq!(iso_ms(NOW), "2025-12-04T12:00:00.000Z");
}

#[test]
fn reads_server_times() {
    for ms in [0, 951_782_400_123, NOW, 1_796_000_000_999] {
        assert_eq!(parse_iso_ms(&iso_ms(ms)), Some(ms));
    }
    assert_eq!(parse_iso_ms("2026-13-01T00:00:00.000Z"), None);
    assert_eq!(parse_iso_ms("yesterday"), None);
}

#[test]
fn the_downtime_copy_is_for_its_person_only_and_goes_stale() {
    let path = scratch("snapshot");
    let key = new_key();
    let s = Store::open(&path, &key).unwrap();
    const OTHER: &str = "9b8a7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d";
    let snap = json!({ "v": 1, "user": { "id": NURSE }, "patients": { "p": { "name": "SECRET-MARKER-name" } } });
    assert_eq!(s.snapshot_for(NURSE, NOW).unwrap(), None);
    s.save_snapshot(NURSE, &snap, NOW).unwrap();
    assert_eq!(s.snapshot_for(NURSE, NOW + 1000).unwrap(), Some((snap.clone(), NOW)));
    assert_eq!(s.snapshot_for(OTHER, NOW + 1000).unwrap(), None, "another person sees nothing");
    // A newer copy replaces the old one, whoever it belongs to.
    s.save_snapshot(OTHER, &json!({ "v": 1 }), NOW + 2000).unwrap();
    assert_eq!(s.snapshot_for(NURSE, NOW + 3000).unwrap(), None);
    // Stale copies are dropped.
    assert!(s.snapshot_for(OTHER, NOW + 2000 + SNAPSHOT_TTL_MS + 1).unwrap().is_none());
    assert!(s.snapshot_for(OTHER, NOW + 3000).unwrap().is_none(), "the stale copy is gone for good");
    assert!(s.save_snapshot("not-a-uuid", &snap, NOW).is_err());
    // The copy sits in the encrypted file like everything else.
    s.save_snapshot(NURSE, &snap, NOW).unwrap();
    s.db.execute_batch("pragma wal_checkpoint(truncate);").unwrap();
    let raw = fs::read(&path).unwrap();
    assert!(!raw.windows(18).any(|w| w == b"SECRET-MARKER-name"));
}

#[test]
fn offline_sign_in_checks_the_code_counts_failures_and_expires() {
    let path = scratch("offline-pin");
    let key = new_key();
    let s = Store::open(&path, &key).unwrap();
    assert_eq!(s.check_pin(NURSE, "482915", NOW).unwrap(), OfflineCheck::Unknown);
    s.remember_pin(NURSE, "Sara", "482915", NOW).unwrap();
    assert_eq!(s.offline_people(NOW).unwrap(), vec![(NURSE.to_string(), "Sara".to_string())]);
    assert_eq!(s.check_pin(NURSE, "482915", NOW).unwrap(), OfflineCheck::Ok { name: "Sara".into() });
    for left in (1..OFFLINE_MAX_FAILURES).rev() {
        assert_eq!(s.check_pin(NURSE, "000000", NOW).unwrap(), OfflineCheck::Wrong { left });
    }
    let until = NOW + OFFLINE_LOCK_MS;
    assert_eq!(s.check_pin(NURSE, "000000", NOW).unwrap(), OfflineCheck::Locked { until_ms: until });
    // Locked: even the right code waits, and the lock survives closing the app.
    drop(s);
    let s = Store::open(&path, &key).unwrap();
    assert_eq!(s.check_pin(NURSE, "482915", NOW + 1000).unwrap(), OfflineCheck::Locked { until_ms: until });
    assert_eq!(s.check_pin(NURSE, "482915", until + 1).unwrap(), OfflineCheck::Ok { name: "Sara".into() });
    // After the lock, a fresh count of 5.
    assert_eq!(s.check_pin(NURSE, "000000", until + 2).unwrap(), OfflineCheck::Wrong { left: OFFLINE_MAX_FAILURES - 1 });
    // Too long since the last sign-in with the internet: gone.
    assert!(s.offline_people(NOW + OFFLINE_SIGN_IN_TTL_MS + 1).unwrap().is_empty());
    assert_eq!(s.check_pin(NURSE, "482915", NOW + OFFLINE_SIGN_IN_TTL_MS + 1).unwrap(), OfflineCheck::Unknown);
    // Only the hash is kept, inside the encrypted file.
    s.remember_pin(NURSE, "Sara", "482915", NOW).unwrap();
    let stored: String = s.db.query_row("select pin_hash from offline_people", [], |r| r.get(0)).unwrap();
    assert!(stored.starts_with("$argon2id$") && !stored.contains("482915"));
    assert!(s.remember_pin(NURSE, "Sara", "12345", NOW).is_err() && s.remember_pin("x", "Sara", "482915", NOW).is_err());
    s.forget_people().unwrap();
    assert_eq!(s.check_pin(NURSE, "482915", NOW).unwrap(), OfflineCheck::Unknown);
}

#[test]
fn each_person_sends_only_their_own_events() {
    let path = scratch("per-person");
    let s = Store::open(&path, &new_key()).unwrap();
    const OTHER: &str = "9b8a7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d";
    let mine = s.record("vitals", PATIENT, &vitals(), NURSE, NOW).unwrap();
    s.record("vitals", PATIENT, &vitals(), OTHER, NOW + 1).unwrap();
    let batch = s.pending(NURSE, 10).unwrap();
    assert_eq!(batch.len(), 1);
    assert_eq!(batch[0].id, mine);
    assert_eq!(s.pending(OTHER, 10).unwrap().len(), 1);
}

#[test]
fn offline_account_sign_in_keeps_only_a_hash_and_counts_failures() {
    let path = scratch("offline-account");
    let s = Store::open(&path, &new_key()).unwrap();
    assert_eq!(s.check_account("Owner@H.org", "pass word 1", NOW).unwrap(), (OfflineCheck::Unknown, None));
    s.remember_account(" Owner@H.org ", NURSE, "Hadi", "pass word 1", NOW).unwrap();
    // The email is matched in any case; the person's id comes back only with the right password.
    assert_eq!(s.check_account("owner@h.org", "pass word 1", NOW).unwrap(), (OfflineCheck::Ok { name: "Hadi".into() }, Some(NURSE.to_string())));
    assert_eq!(s.check_account("owner@h.org", "nope", NOW).unwrap(), (OfflineCheck::Wrong { left: OFFLINE_MAX_FAILURES - 1 }, None));
    // Accounts never appear in the names list of the code sign-in.
    assert!(s.offline_people(NOW).unwrap().is_empty());
    let stored: String = s.db.query_row("select pin_hash from offline_accounts", [], |r| r.get(0)).unwrap();
    assert!(stored.starts_with("$argon2id$") && !stored.contains("pass word 1"));
    assert_eq!(s.check_account("owner@h.org", "pass word 1", NOW + OFFLINE_SIGN_IN_TTL_MS + 1).unwrap().0, OfflineCheck::Unknown);
    assert!(s.remember_account("no-at", NURSE, "Hadi", "x", NOW).is_err() && s.remember_account("a@b.co", "x", "Hadi", "x", NOW).is_err());
    s.remember_account("a@b.co", NURSE, "Hadi", "x", NOW).unwrap();
    s.forget_account("A@B.co").unwrap();
    assert_eq!(s.check_account("a@b.co", "x", NOW).unwrap().0, OfflineCheck::Unknown);
}

#[test]
fn shares_only_its_own_recent_events_and_keeps_a_peers_copy_apart() {
    let a_path = scratch("peer-a");
    let b_path = scratch("peer-b");
    let a = Store::open(&a_path, &new_key()).unwrap();
    let mut b = Store::open(&b_path, &new_key()).unwrap();
    a.remember_pin(NURSE, "Huda", "123456", NOW).unwrap();
    let old = a.record("vitals", PATIENT, &vitals(), NURSE, NOW - PEER_TTL_MS - 1).unwrap();
    let id = a.record("vitals", PATIENT, &vitals(), NURSE, NOW).unwrap();
    let shared = a.own_events_since(0, NOW).unwrap();
    assert_eq!(shared.len(), 1);
    assert_eq!(shared[0].id, id);
    assert_eq!(shared[0].person_name, "Huda");
    assert!(shared.iter().all(|e| e.id != old));
    let dev_a = a.lan_device().unwrap();
    assert_eq!(dev_a, a.lan_device().unwrap());
    assert_ne!(dev_a, b.lan_device().unwrap());

    // A bad event is skipped; the good one is kept once, and the cursor moves on.
    let mut bad = shared[0].clone();
    bad.id = "not-a-uuid".into();
    bad.seq = 99;
    assert_eq!(b.add_peer_events(&dev_a, "Ward 3\u{7}", &[shared[0].clone(), bad], NOW).unwrap(), 1);
    assert_eq!(b.add_peer_events(&dev_a, "Ward 3", &shared, NOW).unwrap(), 0);
    assert_eq!(b.peer_cursor(&dev_a).unwrap(), 99);
    let recs = b.peer_records(NOW).unwrap();
    assert_eq!(recs.len(), 1);
    assert_eq!((recs[0].device_name.as_str(), recs[0].person_name.as_str()), ("Ward 3", "Huda"));
    assert_eq!(b.peer_devices(NOW).unwrap()[0].records, 1);
    // Never sent from here, and never shared on.
    assert!(b.pending(NURSE, 10).unwrap().is_empty());
    assert!(b.own_events_since(0, NOW).unwrap().is_empty());
    // Itself is not a peer.
    let me = b.lan_device().unwrap();
    assert!(b.add_peer_events(&me, "me", &shared, NOW).is_err());
    // Gone after 72 hours.
    b.prune_peers(NOW + PEER_TTL_MS + 1).unwrap();
    assert!(b.peer_records(NOW + PEER_TTL_MS + 1).unwrap().is_empty());
    assert!(b.peer_devices(NOW + PEER_TTL_MS + 1).unwrap().is_empty());
}

#[test]
fn keeps_the_lan_keys() {
    let s = Store::open(&scratch("lan-keys"), &new_key()).unwrap();
    assert_eq!(s.lan_keys().unwrap(), None);
    s.set_lan_keys("[{\"week\":1,\"key\":\"ab\"}]").unwrap();
    assert_eq!(s.lan_keys().unwrap().as_deref(), Some("[{\"week\":1,\"key\":\"ab\"}]"));
}

#[test]
fn hands_out_reserved_numbers_once_and_in_order() {
    let mut s = Store::open(&scratch("numbers"), &new_key()).unwrap();
    assert_eq!(s.take_number("mrn").unwrap(), None);
    assert_eq!(s.numbers_header().unwrap(), "mrn=0;receipt=0");
    let b1 = "0b6a2a3e-1c1d-4e7f-8a9b-0c1d2e3f4a5b";
    let b2 = "1b6a2a3e-1c1d-4e7f-8a9b-0c1d2e3f4a5b";
    s.add_number_block("mrn", b1, 101, 102, NOW).unwrap();
    s.add_number_block("mrn", b1, 101, 102, NOW).unwrap();
    assert!(s.add_number_block("invoice", b2, 1, 2, NOW).is_err());
    assert_eq!(s.take_number("mrn").unwrap(), Some(Taken { block: b1.into(), n: 101 }));
    // A block given again keeps what was taken.
    s.add_number_block("mrn", b1, 101, 102, NOW + 1).unwrap();
    assert_eq!(s.numbers_header().unwrap(), "mrn=102;receipt=0");
    s.add_number_block("mrn", b2, 151, 200, NOW + 2).unwrap();
    assert_eq!(s.numbers_left("mrn").unwrap(), 51);
    assert_eq!(s.take_number("mrn").unwrap().unwrap().n, 102);
    assert_eq!(s.take_number("mrn").unwrap().unwrap().n, 151);
    assert_eq!(s.numbers_header().unwrap(), "mrn=152;receipt=0");
    assert_eq!(s.take_number("receipt").unwrap(), None);
    s.forget_numbers().unwrap();
    assert_eq!(s.numbers_left("mrn").unwrap(), 0);
}
