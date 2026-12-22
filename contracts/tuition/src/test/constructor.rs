use soroban_sdk::{
    testutils::{storage::Instance as _, Address as _, Events as _},
    vec, Address, Env, Event as _, Vec,
};

use super::setup;
use crate::{storage::TTL_EXTEND, Config, Initialized, TuitionContract};

#[test]
fn saves_settings() {
    let s = setup();
    assert_eq!(
        s.client.get_config(),
        Config {
            admin: s.admin.clone(),
            treasury: s.treasury.clone(),
            assets: vec![&s.env, s.xlm.clone(), s.usdc.clone()],
        }
    );
    assert_eq!(s.client.version(), 1);
}

#[test]
fn emits_event() {
    let s = setup();
    assert_eq!(
        s.env.events().all().filter_by_contract(&s.id),
        [Initialized {
            admin: s.admin.clone(),
            treasury: s.treasury.clone(),
            assets: vec![&s.env, s.xlm.clone(), s.usdc.clone()],
        }
        .to_xdr(&s.env, &s.id)]
    );
}

#[test]
fn extends_ttl() {
    let s = setup();
    let ttl = s
        .env
        .as_contract(&s.id, || s.env.storage().instance().get_ttl());
    assert_eq!(ttl, TTL_EXTEND);
}

fn deploy_with(asset_count: u32) {
    let env = Env::default();
    let mut assets: Vec<Address> = Vec::new(&env);
    for _ in 0..asset_count {
        assets.push_back(Address::generate(&env));
    }
    let admin = Address::generate(&env);
    let treasury = Address::generate(&env);
    env.register(TuitionContract, (admin, treasury, assets));
}

#[test]
fn accepts_ten_assets() {
    deploy_with(10);
}

#[test]
#[should_panic(expected = "Error(Contract, #1)")]
fn rejects_no_assets() {
    deploy_with(0);
}

#[test]
#[should_panic(expected = "Error(Contract, #1)")]
fn rejects_too_many_assets() {
    deploy_with(11);
}
