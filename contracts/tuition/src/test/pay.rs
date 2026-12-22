use soroban_sdk::{
    testutils::{Address as _, AuthorizedFunction, AuthorizedInvocation, Events as _},
    token::TokenClient,
    Address, Event as _, IntoVal, Symbol,
};

use super::{Setup, DAY, INVOICE};
use crate::{Error, PayerRecord, PaymentReceived};

#[test]
fn full_payment_goes_to_the_treasury() {
    let s = Setup::with_invoice(50);
    let payer = s.wallet(80);
    s.client.pay(&payer, &s.str(INVOICE), &s.xlm, &50);

    assert_eq!((s.balance(&payer), s.balance(&s.treasury)), (30, 50));
    assert_eq!(s.balance(&s.id), 0);
    let invoice = s.stored(INVOICE).unwrap();
    assert_eq!(
        (invoice.amount_due, invoice.paid, invoice.refunded),
        (50, 50, 0)
    );
    assert_eq!(
        invoice.payers.get(payer),
        Some(PayerRecord {
            paid: 50,
            refunded: 0,
            payments: 1
        })
    );
}

#[test]
fn payer_signs_the_payment_and_the_transfer() {
    let s = Setup::with_invoice(50);
    let payer = s.wallet(80);
    s.client.pay(&payer, &s.str(INVOICE), &s.xlm, &50);
    assert_eq!(
        s.env.auths(),
        [(
            payer.clone(),
            AuthorizedInvocation {
                function: AuthorizedFunction::Contract((
                    s.id.clone(),
                    Symbol::new(&s.env, "pay"),
                    (&payer, s.str(INVOICE), &s.xlm, 50i128).into_val(&s.env),
                )),
                sub_invocations: [AuthorizedInvocation {
                    function: AuthorizedFunction::Contract((
                        s.xlm.clone(),
                        Symbol::new(&s.env, "transfer"),
                        (&payer, &s.treasury, 50i128).into_val(&s.env),
                    )),
                    sub_invocations: [].into(),
                }]
                .into(),
            }
        )]
    );
}

#[test]
fn part_payments_add_up() {
    let s = Setup::with_invoice(50);
    let (student, parent) = (s.wallet(80), s.wallet(80));
    s.client.pay(&student, &s.str(INVOICE), &s.xlm, &10);
    s.client.pay(&parent, &s.str(INVOICE), &s.xlm, &25);
    s.client.pay(&student, &s.str(INVOICE), &s.xlm, &15);

    let invoice = s.stored(INVOICE).unwrap();
    assert_eq!((invoice.paid, s.balance(&s.treasury)), (50, 50));
    let student_record = invoice.payers.get(student).unwrap();
    assert_eq!((student_record.paid, student_record.payments), (25, 2));
    let parent_record = invoice.payers.get(parent).unwrap();
    assert_eq!((parent_record.paid, parent_record.payments), (25, 1));
}

#[test]
fn usdc_invoice_is_paid_in_usdc() {
    let s = Setup::with_invoice(50);
    let payer = s.wallet(80);
    s.client
        .register_invoice(&s.str("PL-USDC0001"), &s.usdc, &20);
    s.client.pay(&payer, &s.str("PL-USDC0001"), &s.usdc, &20);
    assert_eq!(TokenClient::new(&s.env, &s.usdc).balance(&s.treasury), 20);
    assert_eq!(s.balance(&s.treasury), 0);
}

#[test]
fn emits_event() {
    let s = Setup::with_invoice(50);
    let payer = s.wallet(80);
    s.client.pay(&payer, &s.str(INVOICE), &s.xlm, &40);
    assert_eq!(
        s.env.events().all().filter_by_contract(&s.id),
        [PaymentReceived {
            invoice_id: s.str(INVOICE),
            payer,
            asset: s.xlm.clone(),
            amount: 40,
        }
        .to_xdr(&s.env, &s.id)]
    );
}

#[test]
fn payer_does_not_pay_for_renewal_while_there_is_time() {
    let s = Setup::with_invoice(50);
    let payer = s.wallet(80);
    s.skip_days(22);
    let before = s.ttls();
    assert_eq!((before.0, before.2), (8 * DAY, 8 * DAY));
    s.client.pay(&payer, &s.str(INVOICE), &s.xlm, &10);
    assert_eq!(s.ttls(), before);
}

#[test]
fn renews_data_but_never_code_when_time_is_short() {
    let s = Setup::with_invoice(50);
    let payer = s.wallet(80);
    s.env
        .deployer()
        .extend_ttl_for_code(s.id.clone(), 40 * DAY, 40 * DAY);
    s.skip_days(24);
    assert_eq!(s.ttls(), (6 * DAY, 16 * DAY, 6 * DAY));
    s.client.pay(&payer, &s.str(INVOICE), &s.xlm, &10);
    assert_eq!(s.ttls(), (30 * DAY, 16 * DAY, 30 * DAY));
}

/// Tries a payment that must fail, and checks that no money moved and nothing was saved.
fn assert_rejected(s: &Setup, payer: &Address, id: &str, asset: &Address, amount: i128, e: Error) {
    let before = (s.stored(INVOICE), s.balance(payer), s.balance(&s.treasury));
    assert_eq!(
        s.client.try_pay(payer, &s.str(id), asset, &amount),
        Err(Ok(e))
    );
    let after = (s.stored(INVOICE), s.balance(payer), s.balance(&s.treasury));
    assert_eq!(before, after);
}

#[test]
fn rejects_unknown_invoice() {
    let s = Setup::with_invoice(50);
    let payer = s.wallet(80);
    assert_rejected(
        &s,
        &payer,
        "PL-NOTFOUND",
        &s.xlm,
        50,
        Error::InvoiceNotFound,
    );
}

#[test]
fn rejects_wrong_asset() {
    let s = Setup::with_invoice(50);
    let payer = s.wallet(80);
    assert_rejected(&s, &payer, INVOICE, &s.usdc, 50, Error::WrongAsset);
}

#[test]
fn rejects_zero_and_negative_amounts() {
    let s = Setup::with_invoice(50);
    let payer = s.wallet(80);
    for amount in [0, -1, i128::MIN] {
        assert_rejected(&s, &payer, INVOICE, &s.xlm, amount, Error::InvalidAmount);
    }
}

#[test]
fn rejects_overpayment() {
    let s = Setup::with_invoice(50);
    let payer = s.wallet(80);
    assert_rejected(&s, &payer, INVOICE, &s.xlm, 51, Error::Overpayment);
    assert_rejected(&s, &payer, INVOICE, &s.xlm, i128::MAX, Error::Overpayment);
    s.client.pay(&payer, &s.str(INVOICE), &s.xlm, &30);
    assert_rejected(&s, &payer, INVOICE, &s.xlm, 21, Error::Overpayment);
}

#[test]
fn rejects_invoice_already_paid() {
    let s = Setup::with_invoice(50);
    let payer = s.wallet(80);
    s.client.pay(&payer, &s.str(INVOICE), &s.xlm, &50);
    assert_rejected(&s, &payer, INVOICE, &s.xlm, 1, Error::AlreadyPaid);
}

#[test]
fn rejects_the_treasury_paying_itself() {
    let s = Setup::with_invoice(50);
    assert_rejected(&s, &s.treasury, INVOICE, &s.xlm, 50, Error::InvalidPayer);
}

#[test]
fn rejects_an_eleventh_payer() {
    let s = Setup::with_invoice(50);
    let first = s.wallet(80);
    s.client.pay(&first, &s.str(INVOICE), &s.xlm, &1);
    for _ in 0..9 {
        s.client.pay(&s.wallet(80), &s.str(INVOICE), &s.xlm, &1);
    }
    assert_rejected(&s, &s.wallet(80), INVOICE, &s.xlm, 1, Error::TooManyPayers);
    // Someone who already paid can still finish the invoice.
    s.client.pay(&first, &s.str(INVOICE), &s.xlm, &40);
    assert_eq!(s.stored(INVOICE).unwrap().paid, 50);
}

#[test]
fn rejects_payment_without_the_payers_signature() {
    let s = Setup::with_invoice(50);
    let payer = s.wallet(80);
    let stranger = Address::generate(&s.env);
    s.only_signer(
        &stranger,
        "pay",
        (&payer, s.str(INVOICE), &s.xlm, 50i128).into_val(&s.env),
    );
    let result = s.client.try_pay(&payer, &s.str(INVOICE), &s.xlm, &50);
    assert!(matches!(result, Err(Err(_))));
    assert_eq!((s.balance(&payer), s.balance(&s.treasury)), (80, 0));
    assert_eq!(s.stored(INVOICE).unwrap().paid, 0);
}

#[test]
fn not_enough_money_saves_nothing() {
    let s = Setup::with_invoice(50);
    let payer = s.wallet(49);
    assert!(s
        .client
        .try_pay(&payer, &s.str(INVOICE), &s.xlm, &50)
        .is_err());
    assert_eq!((s.balance(&payer), s.balance(&s.treasury)), (49, 0));
    let invoice = s.stored(INVOICE).unwrap();
    assert_eq!((invoice.paid, invoice.payers.len()), (0, 0));
}
