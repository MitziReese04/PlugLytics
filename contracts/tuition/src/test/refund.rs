use soroban_sdk::{
    testutils::{storage::Persistent as _, Address as _, Events as _, Ledger as _},
    token::TokenClient,
    Address, Event as _, IntoVal,
};

use super::{Setup, INVOICE};
use crate::{storage::TTL_EXTEND, DataKey, Error, PayerRecord, RefundIssued};

/// An invoice of 50 XLM, fully paid by one wallet that started with 80.
fn paid() -> (Setup, Address) {
    let s = Setup::with_invoice(50);
    let payer = s.wallet(80);
    s.client.pay(&payer, &s.str(INVOICE), &s.xlm, &50);
    (s, payer)
}

#[test]
fn needs_only_the_admins_signature_after_the_allowance() {
    let (s, payer) = paid();
    s.approve_refunds(100);
    // From here the treasury does not sign anything.
    s.only_signer(
        &s.admin,
        "refund",
        (s.str(INVOICE), &payer, 20i128).into_val(&s.env),
    );
    s.client.refund(&s.str(INVOICE), &payer, &20);

    assert_eq!((s.balance(&payer), s.balance(&s.treasury)), (50, 30));
    let invoice = s.stored(INVOICE).unwrap();
    assert_eq!((invoice.paid, invoice.refunded), (50, 20));
    assert_eq!(
        invoice.payers.get(payer),
        Some(PayerRecord {
            paid: 50,
            refunded: 20,
            payments: 1
        })
    );
    assert_eq!(
        TokenClient::new(&s.env, &s.xlm).allowance(&s.treasury, &s.id),
        80
    );
}

#[test]
fn usdc_refund_comes_back_in_usdc() {
    let s = Setup::with_invoice(50);
    let payer = s.wallet(80);
    let id = s.str("PL-USDC0001");
    s.client.register_invoice(&id, &s.usdc, &20);
    s.client.pay(&payer, &id, &s.usdc, &20);
    let usdc = TokenClient::new(&s.env, &s.usdc);
    usdc.approve(&s.treasury, &s.id, &20, &1_000);
    s.client.refund(&id, &payer, &20);
    assert_eq!((usdc.balance(&payer), usdc.balance(&s.treasury)), (80, 0));
}

#[test]
fn emits_event() {
    let (s, payer) = paid();
    s.approve_refunds(100);
    s.client.refund(&s.str(INVOICE), &payer, &20);
    assert_eq!(
        s.env.events().all().filter_by_contract(&s.id),
        [RefundIssued {
            invoice_id: s.str(INVOICE),
            payer,
            asset: s.xlm.clone(),
            amount: 20,
        }
        .to_xdr(&s.env, &s.id)]
    );
}

#[test]
fn renews_ttl() {
    let (s, payer) = paid();
    s.env
        .ledger()
        .with_mut(|l| l.sequence_number += 17_280 * 70);
    s.approve_refunds(100);
    s.client.refund(&s.str(INVOICE), &payer, &20);
    let key = DataKey::Invoice(s.str(INVOICE));
    let ttl = s
        .env
        .as_contract(&s.id, || s.env.storage().persistent().get_ttl(&key));
    assert_eq!(ttl, TTL_EXTEND);
}

/// Tries a refund that must fail, and checks that no money moved and nothing was saved.
fn assert_rejected(s: &Setup, id: &str, payer: &Address, amount: i128, e: Error) {
    let before = (s.stored(INVOICE), s.balance(payer), s.balance(&s.treasury));
    assert_eq!(s.client.try_refund(&s.str(id), payer, &amount), Err(Ok(e)));
    let after = (s.stored(INVOICE), s.balance(payer), s.balance(&s.treasury));
    assert_eq!(before, after);
}

#[test]
fn never_returns_more_than_was_paid() {
    let (s, payer) = paid();
    s.approve_refunds(1_000);
    assert_rejected(&s, INVOICE, &payer, 51, Error::RefundTooLarge);
    assert_rejected(&s, INVOICE, &payer, i128::MAX, Error::RefundTooLarge);
    s.client.refund(&s.str(INVOICE), &payer, &30);
    assert_rejected(&s, INVOICE, &payer, 21, Error::RefundTooLarge);
    s.client.refund(&s.str(INVOICE), &payer, &20);
    assert_rejected(&s, INVOICE, &payer, 1, Error::RefundTooLarge);
}

#[test]
fn one_payer_cannot_get_another_payers_money() {
    let s = Setup::with_invoice(50);
    let (student, parent) = (s.wallet(80), s.wallet(80));
    s.client.pay(&student, &s.str(INVOICE), &s.xlm, &10);
    s.client.pay(&parent, &s.str(INVOICE), &s.xlm, &40);
    s.approve_refunds(1_000);
    assert_rejected(&s, INVOICE, &student, 11, Error::RefundTooLarge);
    s.client.refund(&s.str(INVOICE), &student, &10);
    assert_eq!((s.balance(&student), s.balance(&parent)), (80, 40));
}

#[test]
fn rejects_wallet_that_did_not_pay() {
    let (s, _) = paid();
    s.approve_refunds(100);
    assert_rejected(&s, INVOICE, &s.wallet(0), 1, Error::PayerNotFound);
}

#[test]
fn rejects_unknown_invoice() {
    let (s, payer) = paid();
    s.approve_refunds(100);
    assert_rejected(&s, "PL-NOTFOUND", &payer, 1, Error::InvoiceNotFound);
}

#[test]
fn rejects_zero_and_negative_amounts() {
    let (s, payer) = paid();
    s.approve_refunds(100);
    for amount in [0, -1, i128::MIN] {
        assert_rejected(&s, INVOICE, &payer, amount, Error::InvalidAmount);
    }
}

#[test]
fn rejects_missing_small_or_expired_allowance() {
    let (s, payer) = paid();
    assert_rejected(&s, INVOICE, &payer, 20, Error::AllowanceTooLow);
    s.approve_refunds(19);
    assert_rejected(&s, INVOICE, &payer, 20, Error::AllowanceTooLow);
    s.approve_refunds(20);
    s.env.ledger().with_mut(|l| l.sequence_number += 1_001);
    assert_rejected(&s, INVOICE, &payer, 20, Error::AllowanceTooLow);
}

#[test]
fn rejects_anyone_but_the_admin() {
    let (s, payer) = paid();
    s.approve_refunds(100);
    for signer in [&payer, &s.treasury, &Address::generate(&s.env)] {
        s.only_signer(
            signer,
            "refund",
            (s.str(INVOICE), &payer, 20i128).into_val(&s.env),
        );
        let result = s.client.try_refund(&s.str(INVOICE), &payer, &20);
        assert!(matches!(result, Err(Err(_))));
    }
    assert_eq!((s.balance(&payer), s.balance(&s.treasury)), (30, 50));
    assert_eq!(s.stored(INVOICE).unwrap().refunded, 0);
}

#[test]
fn empty_treasury_saves_nothing() {
    let (s, payer) = paid();
    s.approve_refunds(100);
    TokenClient::new(&s.env, &s.xlm).transfer(&s.treasury, &s.wallet(0), &50);
    assert!(s.client.try_refund(&s.str(INVOICE), &payer, &20).is_err());
    assert_eq!(s.balance(&payer), 30);
    assert_eq!(s.stored(INVOICE).unwrap().refunded, 0);
}

#[test]
fn refund_does_not_reopen_the_invoice() {
    let (s, payer) = paid();
    s.approve_refunds(100);
    s.client.refund(&s.str(INVOICE), &payer, &50);
    assert_eq!(
        s.client.try_pay(&payer, &s.str(INVOICE), &s.xlm, &1),
        Err(Ok(Error::AlreadyPaid))
    );
}
