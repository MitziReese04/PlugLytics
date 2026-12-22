use soroban_sdk::{
    testutils::{Address as _, Events as _},
    xdr::{ScErrorCode, ScErrorType},
    Address, BytesN, Error as HostError, Event as _, IntoVal,
};

use super::{Setup, INVOICE};
use crate::Upgraded;

/// This same contract, built with `VERSION` set to 2 and nothing else changed.
const V2: &[u8] = include_bytes!("fixtures/tuition_v2.wasm");

fn upload_v2(s: &Setup) -> BytesN<32> {
    s.env.deployer().upload_contract_wasm(V2)
}

#[test]
fn admin_upgrade_keeps_the_saved_data() {
    let s = Setup::with_invoice(50);
    let payer = s.wallet(80);
    let (date, report_hash) = (20_261_223, BytesN::from_array(&s.env, &[7; 32]));
    s.client.pay(&payer, &s.str(INVOICE), &s.xlm, &20);
    s.client.anchor_report(&date, &report_hash);
    let (config, invoice) = (s.client.get_config(), s.client.get_invoice(&s.str(INVOICE)));
    assert_eq!(s.client.version(), 1);

    let v2 = upload_v2(&s);
    s.only_signer(&s.admin, "upgrade", (&v2,).into_val(&s.env));
    s.client.upgrade(&v2);

    assert_eq!(s.client.version(), 2);
    assert_eq!(s.client.get_config(), config);
    assert_eq!(s.client.get_invoice(&s.str(INVOICE)), invoice);
    assert_eq!(s.client.get_latest_report(&date).hash, report_hash);

    // The new code still takes payments on the old invoice.
    s.env.mock_all_auths();
    s.client.pay(&payer, &s.str(INVOICE), &s.xlm, &30);
    assert_eq!(s.client.get_invoice(&s.str(INVOICE)).paid, 50);
}

#[test]
fn emits_event() {
    let s = Setup::with_invoice(50);
    let v2 = upload_v2(&s);
    s.client.upgrade(&v2);
    let expected = Upgraded { new_wasm_hash: v2 }.to_xdr(&s.env, &s.id);
    assert!(s.env.events().all().events().contains(&expected));
}

#[test]
fn rejects_anyone_but_the_admin() {
    let s = Setup::with_invoice(50);
    let v2 = upload_v2(&s);
    for signer in [&s.treasury, &Address::generate(&s.env)] {
        s.only_signer(signer, "upgrade", (&v2,).into_val(&s.env));
        // The signature check stopped it.
        assert_eq!(
            s.client.try_upgrade(&v2),
            Err(Ok(HostError::from_type_and_code(
                ScErrorType::Context,
                ScErrorCode::InvalidAction
            )))
        );
    }
    assert_eq!(s.client.version(), 1);
}

#[test]
fn rejects_code_that_was_never_uploaded() {
    let s = Setup::with_invoice(50);
    let missing = BytesN::from_array(&s.env, &[9; 32]);
    assert!(s.client.try_upgrade(&missing).is_err());
    assert_eq!(s.client.version(), 1);
}
