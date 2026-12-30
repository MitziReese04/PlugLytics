const crypto = require("crypto");

// Proves that this server prepared a transaction, without saving it anywhere. That matters on
// Vercel, where the next request can reach another copy of the site.
// The browser gets the proof with the transaction, and sends it back with the signed one. The
// hash covers every detail and the network, so a changed fee or another network does not match.
function preparedProof({ action, invoiceId, userId, hash }, { secret }) {
  return crypto.createHmac("sha256", secret).update(JSON.stringify(["pluglytics-prepared-v1", action, invoiceId, userId, hash])).digest("hex");
}

function isPrepared(proof, prepared, config) {
  const expected = Buffer.from(preparedProof(prepared, config));
  const given = Buffer.from(String(proof));
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}

module.exports = { preparedProof, isPrepared };
