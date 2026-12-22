//! Saved data, errors and events.

use soroban_sdk::{contracterror, contractevent, contracttype, Address, Map, String, Vec};

// Add new errors and keys at the end, so old numbers and saved data keep working after an upgrade.
#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    /// The allowed asset list is empty or has more than `MAX_ASSETS`.
    InvalidAssetList = 1,
    /// Invoice IDs look like `PL-7K3M9QXA`: `PL-` and 8 capital letters or digits.
    InvalidInvoiceId = 2,
    InvoiceExists = 3,
    AssetNotAllowed = 4,
    /// Amounts must be more than zero.
    InvalidAmount = 5,
    InvoiceNotFound = 6,
    /// The asset is not the one this invoice uses.
    WrongAsset = 7,
    /// The invoice is already paid in full.
    AlreadyPaid = 8,
    /// The payment is more than what is left to pay.
    Overpayment = 9,
    /// The invoice already has `MAX_PAYERS` different payers.
    TooManyPayers = 10,
    /// The treasury cannot pay itself: no money would move.
    InvalidPayer = 11,
    /// This wallet did not pay this invoice.
    PayerNotFound = 12,
    /// The refund is more than this wallet paid and has not got back yet.
    RefundTooLarge = 13,
    /// The treasury must approve a larger or newer refund allowance first.
    AllowanceTooLow = 14,
}

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    Config,
    Invoice(String),
}

/// Set once by the constructor.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Config {
    /// May register invoices, refund, save report hashes and upgrade.
    pub admin: Address,
    /// The school wallet that receives tuition.
    pub treasury: Address,
    /// Token contracts that invoices may use, such as XLM and USDC.
    pub assets: Vec<Address>,
}

/// One invoice. Amounts are in the asset's smallest unit (1 XLM = 10,000,000).
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Invoice {
    pub asset: Address,
    pub amount_due: i128,
    /// Total ever paid. A refund does not lower it.
    pub paid: i128,
    pub refunded: i128,
    pub payers: Map<Address, PayerRecord>,
    /// Unix time, in seconds.
    pub created_at: u64,
}

/// What one wallet paid on one invoice.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PayerRecord {
    pub paid: i128,
    pub refunded: i128,
    /// How many successful payments this wallet made.
    pub payments: u32,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Initialized {
    #[topic]
    pub admin: Address,
    pub treasury: Address,
    pub assets: Vec<Address>,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct InvoiceRegistered {
    #[topic]
    pub invoice_id: String,
    pub asset: Address,
    pub amount_due: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PaymentReceived {
    #[topic]
    pub invoice_id: String,
    #[topic]
    pub payer: Address,
    pub asset: Address,
    pub amount: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct RefundIssued {
    #[topic]
    pub invoice_id: String,
    #[topic]
    pub payer: Address,
    pub asset: Address,
    pub amount: i128,
}
