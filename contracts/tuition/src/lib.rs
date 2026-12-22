#![no_std]
//! PlugLytics tuition contract. Stellar Testnet only.
//! Never store names, emails or student data here: everything is public.

use soroban_sdk::{contract, contractimpl, Address, Env, Map, String, Vec};

mod storage;
mod types;

pub use types::*;

/// Goes up by one each time the contract code is upgraded.
const VERSION: u32 = 1;
/// Keeps the settings small, because every call reads them.
const MAX_ASSETS: u32 = 10;

const INVOICE_ID_PREFIX: &[u8] = b"PL-";
const INVOICE_ID_LEN: usize = 11;

/// Only random-looking codes are allowed, so a name or email cannot be saved by mistake.
fn check_invoice_id(invoice_id: &String) -> Result<(), Error> {
    if invoice_id.len() as usize != INVOICE_ID_LEN {
        return Err(Error::InvalidInvoiceId);
    }
    let mut bytes = [0u8; INVOICE_ID_LEN];
    invoice_id.copy_into_slice(&mut bytes);
    let (prefix, code) = bytes.split_at(INVOICE_ID_PREFIX.len());
    if prefix != INVOICE_ID_PREFIX
        || !code
            .iter()
            .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit())
    {
        return Err(Error::InvalidInvoiceId);
    }
    Ok(())
}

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

    /// Admin only. Saves a new invoice. The ID must be a random code, never personal data.
    pub fn register_invoice(
        env: Env,
        invoice_id: String,
        asset: Address,
        amount_due: i128,
    ) -> Result<(), Error> {
        let config = storage::config(&env);
        config.admin.require_auth();
        check_invoice_id(&invoice_id)?;
        if !config.assets.contains(&asset) {
            return Err(Error::AssetNotAllowed);
        }
        if amount_due <= 0 {
            return Err(Error::InvalidAmount);
        }
        if storage::invoice(&env, &invoice_id).is_some() {
            return Err(Error::InvoiceExists);
        }
        storage::save_invoice(
            &env,
            &invoice_id,
            &Invoice {
                asset: asset.clone(),
                amount_due,
                paid: 0,
                refunded: 0,
                payers: Map::new(&env),
                created_at: env.ledger().timestamp(),
            },
        );
        InvoiceRegistered {
            invoice_id,
            asset,
            amount_due,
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
