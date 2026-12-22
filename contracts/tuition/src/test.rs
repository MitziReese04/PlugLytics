use soroban_sdk::Env;

use crate::{TuitionContract, TuitionContractClient};

#[test]
fn version_is_one() {
    let env = Env::default();
    let id = env.register(TuitionContract, ());
    assert_eq!(TuitionContractClient::new(&env, &id).version(), 1);
}
