// Talks to Stellar Testnet: wallet balance and free test XLM.
(function (root) {
  const XLM = 10000000n; // 1 XLM in its smallest unit

  // 50000000n -> "5", 12345678n -> "1.2345678"
  function formatXlm(amount) {
    const rest = String(amount % XLM).padStart(7, "0").replace(/0+$/, "");
    return (amount / XLM).toLocaleString("en-US") + (rest ? `.${rest}` : "");
  }

  // Two decimals. Fees are rounded up and balances down, so we never promise too much.
  function shortXlm(amount, { up = false } = {}) {
    const cents = (amount + (up ? 99999n : 0n)) / 100000n;
    return `${(cents / 100n).toLocaleString("en-US")}.${String(cents % 100n).padStart(2, "0")}`;
  }

  // What a wallet can really spend. Stellar keeps 0.5 XLM locked for each entry the
  // wallet has, and every wallet starts with 2.
  function spendable(balance, entries) {
    const locked = (2n + BigInt(entries)) * (XLM / 2n);
    return balance > locked ? balance - locked : 0n;
  }

  function createStellar(sdk, config, { TesterError }) {
    const server = new sdk.rpc.Server(config.rpcUrl);

    // null means the wallet is not on Testnet yet, so it has no test XLM.
    async function getBalance(address) {
      try {
        const account = await server.getAccountEntry(address);
        return spendable(BigInt(account.balance), account.numSubEntries);
      } catch (error) {
        if (/account not found/i.test(error.message)) return null;
        throw error;
      }
    }

    async function getFreeXlm(address) {
      const response = await fetch(`${config.friendbotUrl}/?addr=${encodeURIComponent(address)}`);
      if (response.ok) return;
      const body = await response.text().catch(() => "");
      const used = response.status === 400 && /already|exist/i.test(body);
      throw new TesterError(used ? "FAUCET_USED" : "FAUCET_BUSY", `${response.status} ${body}`);
    }

    return { server, getBalance, getFreeXlm };
  }

  const api = { XLM, formatXlm, shortXlm, spendable, createStellar };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.TesterStellar = api;
})(typeof window !== "undefined" ? window : globalThis);
