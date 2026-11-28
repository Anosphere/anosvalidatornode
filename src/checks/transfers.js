import { isObject } from '../util/is-object.js';
import { refuse } from '../util/result.js';
import { ANY_TWO_PAIRS, BREAK_GLASS_PAIR, checkSignaturesDecode } from './account-signatures.js';

/**
 * The door's checks on the four transaction routes a wallet submits to
 * besides /create-account: /anos-transfer, /transfer-to-fund,
 * /payment-to-fund (docs/schemas.md section 12) and /fund-proposal. Each
 * is the worker's shape function, copied with its reasons
 * (transfer.service.js checkShape, fund.service.js
 * checkTransferToFundShape, checkPaymentToFundShape and
 * checkProposalShape), then the signatures object walked under the type's
 * signing rule (account-signatures.js checkSignaturesDecode). The ids, the
 * sender's account and its type, the balance and the verification against
 * the account's keys are the worker's, and so is the question to the
 * masterpod before a payment to the fund is taken.
 */

/** The transactionType of a plain transfer, out of a spending account, as the web app sends it. */
const ANOS_TRANSFER = 'anosTransfer';

/** The transactionType of a transfer out of a guarded account. */
const GUARDED_ANOS_TRANSFER = 'guardedAnosTransfer';

/** The transactionType of a transfer out of a vault account. */
const VAULT_ANOS_TRANSFER = 'vaultAnosTransfer';

/** The transactionType of a transfer out of an assisted account, which two attestors must attest to. */
const ASSISTED_ANOS_TRANSFER = 'assistedAnosTransfer';

/** The transactionType of an escrow transfer, out of a spending account. */
const ESCROW_TRANSFER = 'escrowTransfer';

/** The transactionType of a break-glass move: the whole balance of an account whose keys were lost with its passkey, to a new account of the same type, signed by the break-glass pair, attested by two attestors (docs/schemas.md section 5). */
const BREAK_GLASS_TRANSFER = 'breakGlassTransfer';

/** The transactionType of a stake: a transfer from a spending account to the fund, naming its purpose. */
const TRANSFER_TO_FUND = 'transferToFund';

/** The transactionType of a payment to the fund that is no stake: a transfer from a spending account to the fund, naming what it pays for (docs/schemas.md section 12). */
const PAYMENT_TO_FUND = 'paymentToFund';

/** How payload.paymentFor of a paymentToFund must look, the worker's rule: a short word, 1 to 32 letters and digits, the first a letter. The door keeps no list of the words either. */
const PAYMENT_FOR = /^[A-Za-z][A-Za-z0-9]{0,31}$/;

/** The transactionType of a fund proposal. */
const FUND_PROPOSAL = 'fundProposal';

/**
 * The six transfer types, each with the signing rule its signatures must
 * meet (the worker's TRANSFER_TYPES, reduced to the rule): any two pairs
 * for five of them since 2026-11-07; the break-glass pair alone for the
 * breakGlassTransfer (2026-11-08).
 */
const TRANSFER_RULES = new Map([
  [ANOS_TRANSFER, ANY_TWO_PAIRS],
  [GUARDED_ANOS_TRANSFER, ANY_TWO_PAIRS],
  [VAULT_ANOS_TRANSFER, ANY_TWO_PAIRS],
  [ASSISTED_ANOS_TRANSFER, ANY_TWO_PAIRS],
  [ESCROW_TRANSFER, ANY_TWO_PAIRS],
  [BREAK_GLASS_TRANSFER, BREAK_GLASS_PAIR],
]);

/** True when `transactionType` is one of the six transfer types. */
function isTransferType(transactionType) {
  return TRANSFER_RULES.has(transactionType);
}

/** POST /anos-transfer: the transfer shape, then the signatures under the type's rule. */
export function anosTransferCheck(body) {
  const problem = checkTransferShape(body);
  if (problem) return refuse(400, problem);
  const bad = checkSignaturesDecode(body.signatures, TRANSFER_RULES.get(body.payload.transactionType));
  return bad ? refuse(400, bad) : null;
}

/** POST /transfer-to-fund: the transferToFund shape, then the signatures, any two pairs. */
export function transferToFundCheck(body) {
  const problem = checkTransferToFundShape(body);
  if (problem) return refuse(400, problem);
  const bad = checkSignaturesDecode(body.signatures, ANY_TWO_PAIRS);
  return bad ? refuse(400, bad) : null;
}

/** POST /payment-to-fund: the paymentToFund shape, with the form of paymentFor, then the signatures, any two pairs. */
export function paymentToFundCheck(body) {
  const problem = checkPaymentToFundShape(body);
  if (problem) return refuse(400, problem);
  const bad = checkSignaturesDecode(body.signatures, ANY_TWO_PAIRS);
  return bad ? refuse(400, bad) : null;
}

/** POST /fund-proposal: the fundProposal shape, then the signatures, any two pairs. */
export function fundProposalCheck(body) {
  const problem = checkProposalShape(body);
  if (problem) return refuse(400, problem);
  const bad = checkSignaturesDecode(body.signatures, ANY_TWO_PAIRS);
  return bad ? refuse(400, bad) : null;
}

/** Returns a description of the first structural problem with a transfer, or null if the shape is right. */
function checkTransferShape(body) {
  if (!isObject(body)) return 'body must be a JSON object';
  if (!isObject(body.payload)) return 'payload must be an object';
  const { payload } = body;
  if (typeof payload.accountId !== 'string') return 'payload.accountId must be a string';
  if (typeof payload.transactionId !== 'string') return 'payload.transactionId must be a string';
  if (typeof payload.previousTransactionId !== 'string') return 'payload.previousTransactionId must be a string';
  if (!isTransferType(payload.transactionType)) {
    return `payload.transactionType must be "${ANOS_TRANSFER}", "${GUARDED_ANOS_TRANSFER}", "${VAULT_ANOS_TRANSFER}", "${ASSISTED_ANOS_TRANSFER}", "${ESCROW_TRANSFER}" or "${BREAK_GLASS_TRANSFER}"`;
  }
  if (typeof payload.amount !== 'string') return 'payload.amount must be a string';
  if (typeof payload.accountIdTo !== 'string') return 'payload.accountIdTo must be a string';
  if (typeof payload.createdAt !== 'string') return 'payload.createdAt must be a string';
  if (!isObject(body.signatures)) return 'signatures must be an object';
  return null;
}

/** Returns a description of the first structural problem with a transferToFund, or null. */
function checkTransferToFundShape(body) {
  if (!isObject(body)) return 'body must be a JSON object';
  if (!isObject(body.payload)) return 'payload must be an object';
  const { payload } = body;
  if (typeof payload.accountId !== 'string') return 'payload.accountId must be a string';
  if (typeof payload.transactionId !== 'string') return 'payload.transactionId must be a string';
  if (typeof payload.previousTransactionId !== 'string') return 'payload.previousTransactionId must be a string';
  if (payload.transactionType !== TRANSFER_TO_FUND) return `payload.transactionType must be "${TRANSFER_TO_FUND}"`;
  if (typeof payload.amount !== 'string') return 'payload.amount must be a string';
  if (typeof payload.accountIdTo !== 'string') return 'payload.accountIdTo must be a string';
  if (typeof payload.createdAt !== 'string') return 'payload.createdAt must be a string';
  if (typeof payload.stakeFor !== 'string') return 'payload.stakeFor must be a string';
  if (!isObject(body.signatures)) return 'signatures must be an object';
  return null;
}

/** Returns a description of the first structural problem with a paymentToFund, or null. The form of paymentFor is part of the shape. */
function checkPaymentToFundShape(body) {
  if (!isObject(body)) return 'body must be a JSON object';
  if (!isObject(body.payload)) return 'payload must be an object';
  const { payload } = body;
  if (typeof payload.accountId !== 'string') return 'payload.accountId must be a string';
  if (typeof payload.transactionId !== 'string') return 'payload.transactionId must be a string';
  if (typeof payload.previousTransactionId !== 'string') return 'payload.previousTransactionId must be a string';
  if (payload.transactionType !== PAYMENT_TO_FUND) return `payload.transactionType must be "${PAYMENT_TO_FUND}"`;
  if (typeof payload.amount !== 'string') return 'payload.amount must be a string';
  if (typeof payload.accountIdTo !== 'string') return 'payload.accountIdTo must be a string';
  if (typeof payload.createdAt !== 'string') return 'payload.createdAt must be a string';
  if (typeof payload.paymentFor !== 'string' || !PAYMENT_FOR.test(payload.paymentFor)) {
    return 'payload.paymentFor must be 1 to 32 letters and digits, the first a letter';
  }
  if (!isObject(body.signatures)) return 'signatures must be an object';
  return null;
}

/** Returns a description of the first structural problem with a fundProposal, or null. */
function checkProposalShape(body) {
  if (!isObject(body)) return 'body must be a JSON object';
  if (!isObject(body.payload)) return 'payload must be an object';
  const { payload } = body;
  if (typeof payload.accountId !== 'string') return 'payload.accountId must be a string';
  if (typeof payload.guardianId !== 'string') return 'payload.guardianId must be a string';
  if (payload.transactionType !== FUND_PROPOSAL) return `payload.transactionType must be "${FUND_PROPOSAL}"`;
  if (typeof payload.createdAt !== 'string') return 'payload.createdAt must be a string';
  if (typeof payload.transactionId !== 'string') return 'payload.transactionId must be a string';
  if (!Array.isArray(payload.payouts) || payload.payouts.length === 0) {
    return 'payload.payouts must be an array with at least one payout';
  }
  for (const [i, payout] of payload.payouts.entries()) {
    if (!isObject(payout)) return `payload.payouts[${i}] must be an object`;
    if (typeof payout.accountIdTo !== 'string') return `payload.payouts[${i}].accountIdTo must be a string`;
    if (typeof payout.amount !== 'string') return `payload.payouts[${i}].amount must be a string`;
    if (typeof payout.reason !== 'string') return `payload.payouts[${i}].reason must be a string`;
    if (payout.stakeFor !== undefined && typeof payout.stakeFor !== 'string') {
      return `payload.payouts[${i}].stakeFor must be a string when present`;
    }
  }
  if (!isObject(body.signatures)) return 'signatures must be an object';
  return null;
}
