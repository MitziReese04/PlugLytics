#![no_std]
//! PlugLytics tuition contract. Stellar Testnet only.
//! Never store names, emails or student data here: everything is public.
//!
//! Comments use `//`, not `///`, because `///` text is stored on the network and costs rent.

use soroban_sdk::{
    contract, contractimpl, token::TokenClient, Address, BytesN, ContractExecutable, Env, Map,
    String, Vec,
};

mod storage;
mod types;

pub use types::*;

// Goes up by one each time the contract code is upgraded.
const VERSION: u32 = 1;
// Keeps the settings small, because every call reads them.
const MAX_ASSETS: u32 = 10;
// Keeps each invoice small enough to read and write in one call.
const MAX_PAYERS: u32 = 10;

const INVOICE_ID_PREFIX: &[u8] = b"PL-";
const INVOICE_ID_LEN: usize = 11;

// Only random-looking codes are allowed, so a name or email cannot be saved by mistake.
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

// Checks a YYYYMMDD date, including leap years.
fn check_date(date: u32) -> Result<(), Error> {
    let (year, month, day) = (date / 10_000, date / 100 % 100, date % 100);
    let leap = (year % 4 == 0 && year % 100 != 0) || year % 400 == 0;
    let days = match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 if leap => 29,
        2 => 28,
        _ => return Err(Error::InvalidDate),
    };
    if !(2000..=9999).contains(&year) || day == 0 || day > days {
        return Err(Error::InvalidDate);
    }
    Ok(())
}

#[contract]
pub struct TuitionContract;

#[contractimpl]
impl TuitionContract {
    // Runs once, during deployment, so nobody else can set the admin first.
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

    // Admin only. Saves a new invoice. The ID must be a random code, never personal data.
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

    // Anyone may pay an invoice, in full or in part. The payer signs, and the
    // tokens go straight to the treasury. If any step fails, nothing changes.
    pub fn pay(
        env: Env,
        payer: Address,
        invoice_id: String,
        asset: Address,
        amount: i128,
    ) -> Result<(), Error> {
        payer.require_auth();
        let treasury = storage::config(&env).treasury;
        if payer == treasury {
            return Err(Error::InvalidPayer);
        }
        let mut invoice = storage::invoice(&env, &invoice_id).ok_or(Error::InvoiceNotFound)?;
        if asset != invoice.asset {
            return Err(Error::WrongAsset);
        }
        if amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        let remaining = invoice.amount_due - invoice.paid;
        if remaining == 0 {
            return Err(Error::AlreadyPaid);
        }
        if amount > remaining {
            return Err(Error::Overpayment);
        }
        let mut record = match invoice.payers.get(payer.clone()) {
            Some(record) => record,
            None if invoice.payers.len() >= MAX_PAYERS => return Err(Error::TooManyPayers),
            None => PayerRecord {
                paid: 0,
                refunded: 0,
                payments: 0,
            },
        };
        record.paid += amount;
        record.payments += 1;
        invoice.payers.set(payer.clone(), record);
        invoice.paid += amount;
        storage::save_invoice(&env, &invoice_id, &invoice);

        TokenClient::new(&env, &asset).transfer(&payer, &treasury, &amount);
        PaymentReceived {
            invoice_id,
            payer,
            asset,
            amount,
        }
        .publish(&env);
        Ok(())
    }

    // Admin only. Returns money from the treasury to a wallet that paid.
    //
    // Who signs: the admin signs each refund. The treasury signs only once, earlier,
    // by calling `approve` on the token with this contract as the spender, a limit
    // and an end date. Without that allowance, refunds fail.
    //
    // A refund does not reopen the invoice for payment.
    pub fn refund(env: Env, invoice_id: String, payer: Address, amount: i128) -> Result<(), Error> {
        let config = storage::config(&env);
        config.admin.require_auth();
        let mut invoice = storage::invoice(&env, &invoice_id).ok_or(Error::InvoiceNotFound)?;
        if amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        let mut record = invoice
            .payers
            .get(payer.clone())
            .ok_or(Error::PayerNotFound)?;
        if amount > record.paid - record.refunded {
            return Err(Error::RefundTooLarge);
        }
        let token = TokenClient::new(&env, &invoice.asset);
        let contract = env.current_contract_address();
        if token.allowance(&config.treasury, &contract) < amount {
            return Err(Error::AllowanceTooLow);
        }
        record.refunded += amount;
        invoice.payers.set(payer.clone(), record);
        invoice.refunded += amount;
        storage::save_invoice(&env, &invoice_id, &invoice);

        token.transfer_from(&contract, &config.treasury, &payer, &amount);
        RefundIssued {
            invoice_id,
            payer,
            asset: invoice.asset,
            amount,
        }
        .publish(&env);
        Ok(())
    }

    // Admin only. Saves the SHA-256 hash of a day's report, and returns its version.
    //
    // To correct a report, call this again with the same date. The new hash becomes the
    // next version. Older versions are never replaced or deleted.
    pub fn anchor_report(env: Env, date: u32, hash: BytesN<32>) -> Result<u32, Error> {
        storage::config(&env).admin.require_auth();
        check_date(date)?;
        let latest = storage::report(&env, date, storage::report_versions(&env, date));
        if latest.is_some_and(|report| report.hash == hash) {
            return Err(Error::ReportUnchanged);
        }
        let version = storage::add_report(
            &env,
            date,
            &Report {
                hash: hash.clone(),
                anchored_at: env.ledger().timestamp(),
            },
        );
        ReportAnchored {
            date,
            version,
            hash,
        }
        .publish(&env);
        Ok(version)
    }

    // Admin only. Replaces the contract code, and keeps the contract ID and saved data.
    // The new code must already be uploaded, and must keep an `upgrade` function.
    pub fn upgrade(env: Env, new_wasm_hash: BytesN<32>) {
        storage::config(&env).admin.require_auth();
        storage::extend_instance(&env);
        env.deployer()
            .update_current_contract(ContractExecutable::Wasm(new_wasm_hash.clone()));
        Upgraded { new_wasm_hash }.publish(&env);
    }

    // The version of the contract code that is running.
    pub fn version() -> u32 {
        VERSION
    }

    // The admin, treasury and allowed assets.
    pub fn get_config(env: Env) -> Config {
        storage::config(&env)
    }

    // Amount due, paid and refunded, and what each wallet paid.
    pub fn get_invoice(env: Env, invoice_id: String) -> Result<Invoice, Error> {
        storage::invoice(&env, &invoice_id).ok_or(Error::InvoiceNotFound)
    }

    // How many versions of a day's report are saved. 0 means none.
    pub fn get_report_versions(env: Env, date: u32) -> u32 {
        storage::report_versions(&env, date)
    }

    // One version of a day's report. Version 1 is the original.
    pub fn get_report(env: Env, date: u32, version: u32) -> Result<Report, Error> {
        storage::report(&env, date, version).ok_or(Error::ReportNotFound)
    }

    // The newest version of a day's report.
    pub fn get_latest_report(env: Env, date: u32) -> Result<Report, Error> {
        let version = storage::report_versions(&env, date);
        storage::report(&env, date, version).ok_or(Error::ReportNotFound)
    }
}

#[cfg(test)]
mod test;
