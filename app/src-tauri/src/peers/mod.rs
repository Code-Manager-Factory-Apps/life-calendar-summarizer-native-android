//! Peer validation contract for the Tauri host. Command registration and
//! platform keychain adapters are wired by the host composition slice.

pub const PROTOCOL_VERSION: u8 = 1;
pub const MAX_PEERS: usize = 30;
pub const MAX_PAYLOAD_BYTES: usize = 256_000;
pub const INVITE_TTL_SECONDS: u64 = 300;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PeerIdentity {
    pub id: String,
    pub label: String,
    pub fingerprint: String,
    pub public_key: String,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct RevisionCursor { pub dataset_id: String, pub revision: u64 }

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PairedDevice {
    pub identity: PeerIdentity,
    pub paired_at_ms: u64,
    pub last_seen_ms: u64,
    pub revisions: Vec<RevisionCursor>,
    pub revoked: bool,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum PeerError { GroupFull, PayloadTooLarge, StaleRevision, RevokedDevice }

pub fn validate_group(devices: &[PairedDevice], incoming_id: &str) -> Result<(), PeerError> {
    if devices.iter().any(|device| device.identity.id == incoming_id && device.revoked) {
        return Err(PeerError::RevokedDevice);
    }
    let active = devices.iter().filter(|device| !device.revoked).count();
    let already_paired = devices.iter().any(|device| device.identity.id == incoming_id && !device.revoked);
    if !already_paired && active >= MAX_PEERS { return Err(PeerError::GroupFull); }
    Ok(())
}

pub fn validate_payload(size: usize) -> Result<(), PeerError> {
    if size > MAX_PAYLOAD_BYTES { Err(PeerError::PayloadTooLarge) } else { Ok(()) }
}

pub fn validate_revision(previous: u64, incoming: u64) -> Result<(), PeerError> {
    if incoming <= previous { Err(PeerError::StaleRevision) } else { Ok(()) }
}

pub fn invite_is_expired(created_at_seconds: u64, now_seconds: u64) -> bool {
    now_seconds.saturating_sub(created_at_seconds) > INVITE_TTL_SECONDS || created_at_seconds > now_seconds.saturating_add(30)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn device(id: &str, revoked: bool) -> PairedDevice {
        PairedDevice {
            identity: PeerIdentity { id: id.into(), label: "Device".into(), fingerprint: "fingerprint".into(), public_key: "key".into() },
            paired_at_ms: 0, last_seen_ms: 0, revisions: Vec::new(), revoked,
        }
    }

    #[test]
    fn caps_active_group_at_thirty_but_allows_existing_device() {
        let devices: Vec<_> = (0..30).map(|id| device(&format!("device-{id}"), false)).collect();
        assert_eq!(validate_group(&devices, "device-new"), Err(PeerError::GroupFull));
        assert_eq!(validate_group(&devices, "device-0"), Ok(()));
    }

    #[test]
    fn rejects_revoked_identity_stale_revision_and_oversized_payload() {
        assert_eq!(validate_group(&[device("revoked", true)], "revoked"), Err(PeerError::RevokedDevice));
        assert_eq!(validate_revision(4, 4), Err(PeerError::StaleRevision));
        assert_eq!(validate_payload(MAX_PAYLOAD_BYTES + 1), Err(PeerError::PayloadTooLarge));
    }

    #[test]
    fn expires_old_invites_and_future_clock_skew() {
        assert!(invite_is_expired(100, 401));
        assert!(invite_is_expired(140, 100));
        assert!(!invite_is_expired(100, 200));
    }
}
