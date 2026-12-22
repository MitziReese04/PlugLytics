#![no_std]
//! PlugLytics tuition contract. Stellar Testnet only.
//! Never store names, emails or student data here: everything is public.

use soroban_sdk::{contract, contractimpl, Address, Env, Vec};

mod storage;
mod types;

pub use types::*;

/// Goes up by one each time the contract code is upgraded.
const VERSION: u32 = 1;
/// Keeps the settings small, because every call reads them.
const MAX_ASSETS: u32 = 10;

#[contract]
pub struct TuitionContract;

#[contractimpl]
impl TuitionContract {
    /// Runs once, during deployment, so nobody else can set the admin first.
    pub fn __constructor(
        env: Env,
        admin: Address,
        treasury: Address,
        assets: Vec<Address>,
    ) -> Result<(), Error> {
        if assets.is_empty() || assets.len() > MAX_ASSETS {
            return Err(Error::InvalidAssetList);
        }
        storage::save_config(
            &env,
            &Config {
                admin: admin.clone(),
                treasury: treasury.clone(),
                assets: assets.clone(),
            },
        );
        Initialized {
            admin,
            treasury,
            assets,
        }
        .publish(&env);
        Ok(())
    }

    /// The version of the contract code that is running.
    pub fn version() -> u32 {
        VERSION
    }

    /// The admin, treasury and allowed assets.
    pub fn get_config(env: Env) -> Config {
        storage::config(&env)
    }
}

#[cfg(test)]
mod test;
