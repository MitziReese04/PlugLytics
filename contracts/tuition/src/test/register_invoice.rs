use soroban_sdk::{
    testutils::{storage::Persistent as _, Address as _, Events as _, Ledger as _},
    Address, Event as _, IntoVal, Map,
};

use super::{setup, INVOICE};
use crate::{storage::TTL_EXTEND, DataKey, Error, Invoice, InvoiceRegistered};

#[test]
fn admin_saves_invoice() {
    let s = setup();
    s.env.ledger().set_timestamp(1_800_000_000);
    s.only_signer(
        &s.admin,
        "register_invoice",
        (s.str(INVOICE), &s.xlm, 50i128).into_val(&s.env),
    );
    s.client.register_invoice(&s.str(INVOICE), &s.xlm, &50);
    assert_eq!(
        s.stored(INVOICE),
        Some(Invoice {
            asset: s.xlm.clone(),
            amount_due: 50,
            paid: 0,
            refunded: 0,
            payers: Map::new(&s.env),
            created_at: 1_800_000_000,
        })
    );
}

#[test]
fn accepts_every_allowed_asset() {
    let s = setup();
    s.env.mock_all_auths();
    s.client.register_invoice(&s.str("PL-AAAAAAAA"), &s.xlm, &1);
    s.client
        .register_invoice(&s.str("PL-00000000"), &s.usdc, &i128::MAX);
    assert_eq!(s.stored("PL-00000000").unwrap().asset, s.usdc);
}

#[test]
fn emits_event() {
    let s = setup();
    s.env.mock_all_auths();
    s.client.register_invoice(&s.str(INVOICE), &s.xlm, &50);
    assert_eq!(
        s.env.events().all().filter_by_contract(&s.id),
        [InvoiceRegistered {
            invoice_id: s.str(INVOICE),
            asset: s.xlm.clone(),
            amount_due: 50,
        }
        .to_xdr(&s.env, &s.id)]
    );
}

#[test]
fn extends_ttl() {
    let s = setup();
    s.env.mock_all_auths();
    s.client.register_invoice(&s.str(INVOICE), &s.xlm, &50);
    let key = DataKey::Invoice(s.str(INVOICE));
    let ttl = s
        .env
        .as_contract(&s.id, || s.env.storage().persistent().get_ttl(&key));
    assert_eq!(ttl, TTL_EXTEND);
}

#[test]
fn rejects_anyone_but_the_admin() {
    let s = setup();
    for stranger in [Address::generate(&s.env), s.treasury.clone()] {
        s.only_signer(
            &stranger,
            "register_invoice",
            (s.str(INVOICE), &s.xlm, 50i128).into_val(&s.env),
        );
        let result = s.client.try_register_invoice(&s.str(INVOICE), &s.xlm, &50);
        // Err(Err(_)) means the signature check stopped it, not one of our own errors.
        assert!(matches!(result, Err(Err(_))));
    }
    assert_eq!(s.stored(INVOICE), None);
}

#[test]
fn rejects_ids_that_are_not_random_codes() {
    let s = setup();
    s.env.mock_all_auths();
    for id in [
        "",
        "PL-",
        "PL-7K3M9QX",
        "PL-7K3M9QXAB",
        "PL-7k3m9qxa",
        "XX-7K3M9QXA",
        "PL-7K3M 9QX",
        "juan@school",
        "Juan dela Cruz",
    ] {
        assert_eq!(
            s.client.try_register_invoice(&s.str(id), &s.xlm, &50),
            Err(Ok(Error::InvalidInvoiceId)),
            "{id}"
        );
    }
}

#[test]
fn rejects_asset_that_is_not_allowed() {
    let s = setup();
    s.env.mock_all_auths();
    let other = Address::generate(&s.env);
    assert_eq!(
        s.client.try_register_invoice(&s.str(INVOICE), &other, &50),
        Err(Ok(Error::AssetNotAllowed))
    );
    assert_eq!(s.stored(INVOICE), None);
}

#[test]
fn rejects_zero_and_negative_amounts() {
    let s = setup();
    s.env.mock_all_auths();
    for amount in [0, -1, i128::MIN] {
        assert_eq!(
            s.client
                .try_register_invoice(&s.str(INVOICE), &s.xlm, &amount),
            Err(Ok(Error::InvalidAmount))
        );
    }
}

#[test]
fn rejects_duplicate_and_keeps_the_first() {
    let s = setup();
    s.env.mock_all_auths();
    s.client.register_invoice(&s.str(INVOICE), &s.xlm, &50);
    assert_eq!(
        s.client.try_register_invoice(&s.str(INVOICE), &s.usdc, &99),
        Err(Ok(Error::InvoiceExists))
    );
    let saved = s.stored(INVOICE).unwrap();
    assert_eq!((saved.asset, saved.amount_due), (s.xlm.clone(), 50));
}
