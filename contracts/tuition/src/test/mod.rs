extern crate std;

use soroban_sdk::{testutils::Address as _, vec, Address, Env};

use crate::{TuitionContract, TuitionContractClient};

mod constructor;

/// A deployed contract with two allowed assets.
pub struct Setup {
    pub env: Env,
    pub id: Address,
    pub client: TuitionContractClient<'static>,
    pub admin: Address,
    pub treasury: Address,
    pub xlm: Address,
    pub usdc: Address,
}

pub fn setup() -> Setup {
    let env = Env::default();
    let admin = Address::generate(&env);
    let treasury = Address::generate(&env);
    let issuer = Address::generate(&env);
    let xlm = env
        .register_stellar_asset_contract_v2(issuer.clone())
        .address();
    let usdc = env.register_stellar_asset_contract_v2(issuer).address();
    let id = env.register(
        TuitionContract,
        (&admin, &treasury, vec![&env, xlm.clone(), usdc.clone()]),
    );
    let client = TuitionContractClient::new(&env, &id);
    Setup {
        env,
        id,
        client,
        admin,
        treasury,
        xlm,
        usdc,
    }
}
