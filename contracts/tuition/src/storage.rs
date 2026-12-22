//! Reads and writes saved data, and keeps it from expiring.

use soroban_sdk::{Env, String};

use crate::{Config, DataKey, Invoice};

/// About one day: a ledger closes roughly every 5 seconds.
const DAY_IN_LEDGERS: u32 = 17_280;
/// When less than 30 days are left, renew to 90 days.
pub const TTL_THRESHOLD: u32 = DAY_IN_LEDGERS * 30;
pub const TTL_EXTEND: u32 = DAY_IN_LEDGERS * 90;

pub fn extend_instance(env: &Env) {
    env.storage()
        .instance()
        .extend_ttl(TTL_THRESHOLD, TTL_EXTEND);
}

pub fn config(env: &Env) -> Config {
    // Always present: the constructor saves it.
    env.storage().instance().get(&DataKey::Config).unwrap()
}

pub fn save_config(env: &Env, config: &Config) {
    env.storage().instance().set(&DataKey::Config, config);
    extend_instance(env);
}

pub fn invoice(env: &Env, invoice_id: &String) -> Option<Invoice> {
    env.storage()
        .persistent()
        .get(&DataKey::Invoice(invoice_id.clone()))
}

pub fn save_invoice(env: &Env, invoice_id: &String, invoice: &Invoice) {
    let key = DataKey::Invoice(invoice_id.clone());
    env.storage().persistent().set(&key, invoice);
    env.storage()
        .persistent()
        .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND);
    extend_instance(env);
}
