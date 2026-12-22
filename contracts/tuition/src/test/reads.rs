use soroban_sdk::{testutils::Ledger as _, BytesN};

use super::{setup, Setup, INVOICE};
use crate::{Error, Report};

const DATE: u32 = 20_261_223;

#[test]
fn invoice_shows_due_paid_and_refunded() {
    let s = Setup::with_invoice(50);
    let payer = s.wallet(80);
    s.client.pay(&payer, &s.str(INVOICE), &s.xlm, &40);
    s.approve_refunds(100);
    s.client.refund(&s.str(INVOICE), &payer, &15);

    s.env.set_auths(&[]); // Reading needs no signature.
    let invoice = s.client.get_invoice(&s.str(INVOICE));
    assert_eq!(
        (invoice.amount_due, invoice.paid, invoice.refunded),
        (50, 40, 15)
    );
    assert_eq!(invoice.asset, s.xlm);
    let record = invoice.payers.get(payer).unwrap();
    assert_eq!((record.paid, record.refunded, record.payments), (40, 15, 1));
}

#[test]
fn every_report_version_can_be_read() {
    let s = setup();
    s.env.mock_all_auths();
    let report = |fill: u8| Report {
        hash: BytesN::from_array(&s.env, &[fill; 32]),
        anchored_at: fill as u64,
    };
    for version in 1..=3u8 {
        s.env.ledger().set_timestamp(version as u64);
        s.client.anchor_report(&DATE, &report(version).hash);
    }

    s.env.set_auths(&[]); // Reading needs no signature.
    assert_eq!(s.client.get_report_versions(&DATE), 3);
    for version in 1..=3u8 {
        assert_eq!(
            s.client.get_report(&DATE, &(version as u32)),
            report(version)
        );
    }
    assert_eq!(s.client.get_latest_report(&DATE), report(3));
}

#[test]
fn unknown_invoice_is_not_found() {
    let s = setup();
    assert_eq!(
        s.client.try_get_invoice(&s.str(INVOICE)),
        Err(Ok(Error::InvoiceNotFound))
    );
}

#[test]
fn unknown_report_is_not_found() {
    let s = setup();
    s.env.mock_all_auths();
    assert_eq!(s.client.get_report_versions(&DATE), 0);
    assert_eq!(
        s.client.try_get_latest_report(&DATE),
        Err(Ok(Error::ReportNotFound))
    );
    s.client
        .anchor_report(&DATE, &BytesN::from_array(&s.env, &[1; 32]));
    for version in [0, 2] {
        assert_eq!(
            s.client.try_get_report(&DATE, &version),
            Err(Ok(Error::ReportNotFound))
        );
    }
}
