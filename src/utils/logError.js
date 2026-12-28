const HIDDEN = "[hidden]";
const SECRET_SETTINGS = /SECRET|TOKEN|PRIVATE|PASSWORD|API_KEY|RPC_URL/;

// Removes anything that looks like a secret, and the value of every secret setting.
function hideSecrets(text, env = process.env) {
  let safe = String(text);
  const values = Object.keys(env).filter((name) => SECRET_SETTINGS.test(name)).map((name) => String(env[name] || "").trim());
  for (const value of values.filter((item) => item.length >= 8).sort((a, b) => b.length - a.length)) safe = safe.replaceAll(value, HIDDEN);
  return safe
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g, HIDDEN)
    .replace(/\bS[A-Z2-7]{55}\b/g, HIDDEN) // A Stellar secret key.
    .replace(/\beyJ[\w-]+\.[\w-]+\.[\w-]*/g, HIDDEN) // A login token.
    .replace(/(https?:\/\/)[^\s/@]+@/g, `$1${HIDDEN}@`)
    .replace(/(https?:\/\/[^\s?]+)\?[^\s)]*/g, `$1?${HIDDEN}`);
}

// Writes the real error to the server's log. Visitors only see a general message.
// Give only a short name of the place, never a request body or a header.
function logError(place, error, { write = console.error, env = process.env } = {}) {
  const parts = [];
  for (let current = error; current && parts.length < 4; current = current.cause) {
    const code = current.code ? `[${current.code}] ` : "";
    parts.push(`${code}${current.stack || current.message || current}`);
  }
  write(hideSecrets(`[error] ${place}: ${parts.join("\nCaused by: ")}`, env));
}

module.exports = { logError, hideSecrets };
