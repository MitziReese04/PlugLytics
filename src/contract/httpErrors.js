const { sendError } = require("../utils/envelope");
const { ContractConfigError } = require("./config");
const { ContractError } = require("./client");
const { CannotCompare } = require("./compare");
const { logError } = require("../utils/logError");

// Everything that is not listed is a conflict with the current state (409).
const HTTP_STATUS = { VALIDATION_ERROR: 400, WRONG_TRANSACTION: 422, WRONG_WALLET: 422, CONTRACT_UNAVAILABLE: 502, NOT_ACCEPTED: 502, NETWORK_BUSY: 503 };

// Sends a clear answer for a known problem. Returns undefined for any other error.
function sendContractError(res, error) {
  if (error instanceof ContractError) {
    const status = HTTP_STATUS[error.code] || 409;
    if (status >= 500 && error.cause) logError("Contract request", error);
    return sendError(res, status, error.code, error.message);
  }
  if (error instanceof CannotCompare) return sendError(res, error.code === "STELLAR_UNAVAILABLE" ? 502 : 409, error.code, error.message);
  if (error instanceof ContractConfigError) return sendError(res, 503, "CONTRACT_NOT_CONFIGURED", "Contract payments are not set up on this server");
  return undefined;
}

module.exports = { sendContractError };
