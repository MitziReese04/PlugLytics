use soroban_sdk::{
    testutils::{storage::Persistent as _, Address as _, Events as _, Ledger as _},
    Address, BytesN, Event as _, IntoVal,
};

use super::{setup, Setup};
use crate::{storage, storage::TTL_EXTEND, DataKey, Error, Report, ReportAnchored};

const DATE: u32 = 20_261_223;

fn hash(s: &Setup, fill: u8) -> BytesN<32> {
    BytesN::from_array(&s.env, &[fill; 32])
}

fn stored(s: &Setup, version: u32) -> Option<Report> {
    s.env
        .as_contract(&s.id, || storage::report(&s.env, DATE, version))
}

fn versions(s: &Setup) -> u32 {
    s.env
        .as_contract(&s.id, || storage::report_versions(&s.env, DATE))
}

#[test]
fn admin_saves_a_report_hash() {
    let s = setup();
    s.env.ledger().set_timestamp(1_800_000_000);
    s.only_signer(
        &s.admin,
        "anchor_report",
        (DATE, hash(&s, 1)).into_val(&s.env),
    );
    assert_eq!(s.client.anchor_report(&DATE, &hash(&s, 1)), 1);
    assert_eq!(
        stored(&s, 1),
        Some(Report {
            hash: hash(&s, 1),
            anchored_at: 1_800_000_000
        })
    );
}

#[test]
fn corrections_keep_every_older_version() {
    let s = setup();
    s.env.mock_all_auths();
    for version in 1..=3u8 {
        s.env.ledger().set_timestamp(1_000 * version as u64);
        assert_eq!(
            s.client.anchor_report(&DATE, &hash(&s, version)),
            version as u32
        );
    }
    assert_eq!(versions(&s), 3);
    for version in 1..=3u8 {
        assert_eq!(
            stored(&s, version as u32),
            Some(Report {
                hash: hash(&s, version),
                anchored_at: 1_000 * version as u64
            })
        );
    }
}

#[test]
fn a_correction_can_go_back_to_an_older_hash() {
    let s = setup();
    s.env.mock_all_auths();
    s.client.anchor_report(&DATE, &hash(&s, 1));
    s.client.anchor_report(&DATE, &hash(&s, 2));
    assert_eq!(s.client.anchor_report(&DATE, &hash(&s, 1)), 3);
}

#[test]
fn each_date_has_its_own_versions() {
    let s = setup();
    s.env.mock_all_auths();
    s.client.anchor_report(&DATE, &hash(&s, 1));
    s.client.anchor_report(&DATE, &hash(&s, 2));
    assert_eq!(s.client.anchor_report(&(DATE + 1), &hash(&s, 2)), 1);
    assert_eq!(versions(&s), 2);
}

#[test]
fn emits_event_for_a_correction() {
    let s = setup();
    s.env.mock_all_auths();
    s.client.anchor_report(&DATE, &hash(&s, 1));
    s.client.anchor_report(&DATE, &hash(&s, 2));
    assert_eq!(
        s.env.events().all().filter_by_contract(&s.id),
        [ReportAnchored {
            date: DATE,
            version: 2,
            hash: hash(&s, 2),
        }
        .to_xdr(&s.env, &s.id)]
    );
}

#[test]
fn extends_ttl() {
    let s = setup();
    s.env.mock_all_auths();
    s.client.anchor_report(&DATE, &hash(&s, 1));
    for key in [DataKey::Report(DATE, 1), DataKey::ReportVersions(DATE)] {
        let ttl = s
            .env
            .as_contract(&s.id, || s.env.storage().persistent().get_ttl(&key));
        assert_eq!(ttl, TTL_EXTEND);
    }
}

#[test]
fn rejects_the_same_hash_twice_in_a_row() {
    let s = setup();
    s.env.mock_all_auths();
    s.client.anchor_report(&DATE, &hash(&s, 1));
    assert_eq!(
        s.client.try_anchor_report(&DATE, &hash(&s, 1)),
        Err(Ok(Error::ReportUnchanged))
    );
    assert_eq!(versions(&s), 1);
}

#[test]
fn rejects_anyone_but_the_admin_even_for_corrections() {
    let s = setup();
    s.env.mock_all_auths();
    s.client.anchor_report(&DATE, &hash(&s, 1));
    for signer in [&s.treasury, &Address::generate(&s.env)] {
        s.only_signer(
            signer,
            "anchor_report",
            (DATE, hash(&s, 2)).into_val(&s.env),
        );
        let result = s.client.try_anchor_report(&DATE, &hash(&s, 2));
        assert!(matches!(result, Err(Err(_))));
    }
    assert_eq!(versions(&s), 1);
}

#[test]
fn checks_dates() {
    let s = setup();
    s.env.mock_all_auths();
    for bad in [
        0,
        20_261_301,
        20_260_001,
        20_261_200,
        20_261_232,
        20_260_431,
        20_260_229,
        21_000_229,
        19_991_231,
        261_223,
        100_000_101,
        u32::MAX,
    ] {
        assert_eq!(
            s.client.try_anchor_report(&bad, &hash(&s, 1)),
            Err(Ok(Error::InvalidDate)),
            "{bad}"
        );
    }
    for good in [20_000_229, 20_280_229, 20_260_430, 20_261_231] {
        assert_eq!(s.client.anchor_report(&good, &hash(&s, 1)), 1, "{good}");
    }
}
