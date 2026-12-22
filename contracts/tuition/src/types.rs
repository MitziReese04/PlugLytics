//! Saved data, errors and events.

use soroban_sdk::{contracterror, contractevent, contracttype, Address, Vec};

// Add new errors and keys at the end, so old numbers and saved data keep working after an upgrade.
#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    /// The allowed asset list is empty or has more than `MAX_ASSETS`.
    InvalidAssetList = 1,
}

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    Config,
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

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Initialized {
    #[topic]
    pub admin: Address,
    pub treasury: Address,
    pub assets: Vec<Address>,
}
