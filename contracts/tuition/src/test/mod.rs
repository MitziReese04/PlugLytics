extern crate std;

use soroban_sdk::{
    testutils::{
        storage::Persistent as _, Address as _, Deployer as _, Ledger as _, MockAuth,
        MockAuthInvoke,
    },
    token::{StellarAssetClient, TokenClient},
    vec, Address, Env, String, Val, Vec,
};

use crate::{storage, DataKey, Invoice, TuitionContract, TuitionContractClient};

mod anchor_report;
mod constructor;
mod pay;
mod reads;
mod refund;
mod register_invoice;
mod upgrade;

pub const DAY: u32 = 17_280;
pub const INVOICE: &str = "PL-7K3M9QXA";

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
    // Same as Testnet: new data lasts 7 days unless the contract renews it.
    env.ledger().with_mut(|l| {
        l.min_persistent_entry_ttl = 7 * DAY;
        l.max_entry_ttl = 180 * DAY;
    });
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

impl Setup {
    /// How long the settings, the code and `INVOICE` will still be stored.
    pub fn ttls(&self) -> (u32, u32, u32) {
        let deployer = self.env.deployer();
        let key = DataKey::Invoice(self.str(INVOICE));
        let invoice = self
            .env
            .as_contract(&self.id, || self.env.storage().persistent().get_ttl(&key));
        (
            deployer.get_contract_instance_ttl(&self.id),
            deployer.get_contract_code_ttl(&self.id),
            invoice,
        )
    }

    pub fn skip_days(&self, days: u32) {
        self.env
            .ledger()
            .with_mut(|l| l.sequence_number += days * DAY);
    }

    /// Everyone's signature is accepted, and `INVOICE` is ready to be paid in XLM.
    pub fn with_invoice(amount_due: i128) -> Setup {
        let s = setup();
        s.env.mock_all_auths();
        s.client
            .register_invoice(&s.str(INVOICE), &s.xlm, &amount_due);
        s
    }

    /// A new wallet holding `amount` of both assets.
    pub fn wallet(&self, amount: i128) -> Address {
        let wallet = Address::generate(&self.env);
        for asset in [&self.xlm, &self.usdc] {
            StellarAssetClient::new(&self.env, asset)
                .mock_all_auths()
                .mint(&wallet, &amount);
        }
        wallet
    }

    /// The treasury lets the contract return up to `amount` XLM for 1,000 ledgers.
    pub fn approve_refunds(&self, amount: i128) {
        let until = self.env.ledger().sequence() + 1_000;
        TokenClient::new(&self.env, &self.xlm).approve(&self.treasury, &self.id, &amount, &until);
    }

    pub fn balance(&self, wallet: &Address) -> i128 {
        TokenClient::new(&self.env, &self.xlm).balance(wallet)
    }

    pub fn str(&self, text: &str) -> String {
        String::from_str(&self.env, text)
    }

    /// Reads an invoice straight from storage.
    pub fn stored(&self, invoice_id: &str) -> Option<Invoice> {
        let id = self.str(invoice_id);
        self.env
            .as_contract(&self.id, || storage::invoice(&self.env, &id))
    }

    /// From now on, only `signer` signs, and only this exact call.
    pub fn only_signer(&self, signer: &Address, fn_name: &str, args: Vec<Val>) {
        self.env.mock_auths(&[MockAuth {
            address: signer,
            invoke: &MockAuthInvoke {
                contract: &self.id,
                fn_name,
                args,
                sub_invokes: &[],
            },
        }]);
    }
}
