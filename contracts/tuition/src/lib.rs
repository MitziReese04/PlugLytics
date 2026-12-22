#![no_std]
//! PlugLytics tuition contract. Stellar Testnet only.
//! Never store names, emails or student data here: everything is public.

use soroban_sdk::{contract, contractimpl};

/// Goes up by one each time the contract code is upgraded.
const VERSION: u32 = 1;

#[contract]
pub struct TuitionContract;

#[contractimpl]
impl TuitionContract {
    /// The version of the contract code that is running.
    pub fn version() -> u32 {
        VERSION
    }
}

#[cfg(test)]
mod test;
