//! Reads and writes saved data, and keeps it from expiring.

use soroban_sdk::{Env, String};

use crate::{Config, DataKey, Invoice, Report};

/// About one day: a ledger closes roughly every 5 seconds.
const DAY_IN_LEDGERS: u32 = 17_280;
/// Data is renewed to 30 days, but only when less than 7 days are left. So a payer
/// never pays for renewal while there is still enough time.
pub const TTL_THRESHOLD: u32 = DAY_IN_LEDGERS * 7;
pub const TTL_EXTEND: u32 = DAY_IN_LEDGERS * 30;

/// Renews the settings only. The contract code is much larger and costs far more to
/// renew, so the school does that separately (see README.md), never the payer.
pub fn extend_instance(env: &Env) {
    env.deployer().extend_ttl_for_contract_instance(
        env.current_contract_address(),
        TTL_THRESHOLD,
        TTL_EXTEND,
    );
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

/// How many versions are saved for a date. 0 means none.
pub fn report_versions(env: &Env, date: u32) -> u32 {
    env.storage()
        .persistent()
        .get(&DataKey::ReportVersions(date))
        .unwrap_or(0)
}

pub fn report(env: &Env, date: u32, version: u32) -> Option<Report> {
    env.storage()
        .persistent()
        .get(&DataKey::Report(date, version))
}

/// Saves the report as the next version, next to the older ones. Returns its number.
pub fn add_report(env: &Env, date: u32, report: &Report) -> u32 {
    let version = report_versions(env, date) + 1;
    let report_key = DataKey::Report(date, version);
    let versions_key = DataKey::ReportVersions(date);
    let storage = env.storage().persistent();
    storage.set(&report_key, report);
    storage.set(&versions_key, &version);
    storage.extend_ttl(&report_key, TTL_THRESHOLD, TTL_EXTEND);
    storage.extend_ttl(&versions_key, TTL_THRESHOLD, TTL_EXTEND);
    extend_instance(env);
    version
}
