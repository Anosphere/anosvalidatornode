import { createAccountCheck } from '../checks/create-account.js';
import {
  assistedTransferCancel,
  attestation,
  breakGlassCancel,
  escrowCancel,
  escrowDispute,
  escrowSuccess,
  escrowVerdict,
  followUpCheck,
  guardianVote,
  lockedTransferCancel,
} from '../checks/follow-ups.js';
import { publicReadCheck, signedReadCheck } from '../checks/reads.js';
import { anosTransferCheck, fundProposalCheck, paymentToFundCheck, transferToFundCheck } from '../checks/transfers.js';
import {
  attachmentApprovalCheck,
  chainLinksCheck,
  finalDeclarationCheck,
  heldRowsCheck,
  ignoreVoteCheck,
  joinRequestCheck,
  noAnswerReportCheck,
  officialListCheck,
  proofOfAcceptanceCheck,
  proofOfAttachmentAcceptanceCheck,
  proofOfIgnoreVoteCheck,
  readyAnnouncementCheck,
  readyCheck,
  tablesRowsCheck,
  transactionApprovalCheck,
} from '../checks/validator-messages.js';

/**
 * The route table of the validator door: port 3000, forwarded to
 * WORKER_IP:3000. Every path the validator answers bar GET / (not
 * forwarded) and GET /health (the door answers its own, with the worker's
 * embedded), each { method, path, maxBytes, check }: `maxBytes` is the body
 * cap the door reads the body with (KB is 1024 bytes; nginx caps the whole
 * port at the largest, 256k), `check` a function of the parsed body
 * answering null or { status, reason }. The caps are generous so nothing
 * legitimate hits them: a create-account measures 57.7 KB, a transfer or
 * follow-up with three pairs 28 KB, a signed read 9.5 KB, a proof with 24
 * receipts 8.5 KB, an official list of 1000 ids 65.7 KB, a chain chunk
 * read, a vote request, a report, a join request, a held rows request, a
 * ready and a tables rows request under 1 KB each, a proof of a vote with
 * 24 receipts about 12 KB.
 * A worker's answer is relayed whole whatever its size (door/forward.js):
 * a chunk of a hundred account creations, about six megabytes, passes as
 * it is.
 */
export const validatorRoutes = Object.freeze([
  // What a wallet submits.
  { method: 'POST', path: '/create-account', maxBytes: 96 * 1024, check: createAccountCheck },
  { method: 'POST', path: '/anos-transfer', maxBytes: 64 * 1024, check: anosTransferCheck },
  { method: 'POST', path: '/transfer-to-fund', maxBytes: 64 * 1024, check: transferToFundCheck },
  { method: 'POST', path: '/payment-to-fund', maxBytes: 64 * 1024, check: paymentToFundCheck },
  { method: 'POST', path: '/fund-proposal', maxBytes: 64 * 1024, check: fundProposalCheck },

  // The six follow-up routes, each with the kinds its worker handler
  // allows; /break-glass-cancel since 2026-11-08 (docs/schemas.md section 5).
  { method: 'POST', path: '/attestation', maxBytes: 64 * 1024, check: followUpCheck([attestation]) },
  { method: 'POST', path: '/assisted-transfer-cancel', maxBytes: 64 * 1024, check: followUpCheck([assistedTransferCancel]) },
  { method: 'POST', path: '/locked-transfer-cancel', maxBytes: 64 * 1024, check: followUpCheck([lockedTransferCancel]) },
  { method: 'POST', path: '/break-glass-cancel', maxBytes: 64 * 1024, check: followUpCheck([breakGlassCancel]) },
  { method: 'POST', path: '/guardian-vote', maxBytes: 64 * 1024, check: followUpCheck([guardianVote]) },
  {
    method: 'POST',
    path: '/escrow-signature',
    maxBytes: 64 * 1024,
    check: followUpCheck([escrowSuccess, escrowCancel, escrowDispute, escrowVerdict]),
  },

  // The signed reads: the account level and the attestor level.
  { method: 'POST', path: '/get-account', maxBytes: 16 * 1024, check: signedReadCheck },
  { method: 'POST', path: '/list-transactions', maxBytes: 16 * 1024, check: signedReadCheck },
  { method: 'POST', path: '/list-escrows', maxBytes: 16 * 1024, check: signedReadCheck },
  { method: 'POST', path: '/get-assisted-transfer', maxBytes: 16 * 1024, check: signedReadCheck },
  { method: 'POST', path: '/get-locked-transfer', maxBytes: 16 * 1024, check: signedReadCheck },
  { method: 'POST', path: '/list-assisted-transfers', maxBytes: 16 * 1024, check: signedReadCheck },
  { method: 'POST', path: '/list-disputed-escrows', maxBytes: 16 * 1024, check: signedReadCheck },

  // The public reads (docs/schemas.md sections 6, 7 and 12).
  { method: 'POST', path: '/list-dao-stakes', maxBytes: 4 * 1024, check: publicReadCheck },
  { method: 'POST', path: '/list-fund-proposals', maxBytes: 4 * 1024, check: publicReadCheck },
  { method: 'POST', path: '/get-fund-proposal', maxBytes: 4 * 1024, check: publicReadCheck },
  { method: 'POST', path: '/list-fund-payments', maxBytes: 4 * 1024, check: publicReadCheck },
  { method: 'POST', path: '/confirm-transaction', maxBytes: 4 * 1024, check: publicReadCheck },

  // Validator to validator, verified against the registry.
  { method: 'POST', path: '/transaction-approval', maxBytes: 96 * 1024, check: transactionApprovalCheck },
  { method: 'POST', path: '/proof-of-acceptance', maxBytes: 64 * 1024, check: proofOfAcceptanceCheck },
  { method: 'POST', path: '/attachment-approval', maxBytes: 64 * 1024, check: attachmentApprovalCheck },
  { method: 'POST', path: '/proof-of-attachment-acceptance', maxBytes: 64 * 1024, check: proofOfAttachmentAcceptanceCheck },
  { method: 'POST', path: '/ready-announcement', maxBytes: 4 * 1024, check: readyAnnouncementCheck },
  { method: 'POST', path: '/official-list', maxBytes: 256 * 1024, check: officialListCheck },
  { method: 'POST', path: '/final-declaration', maxBytes: 256 * 1024, check: finalDeclarationCheck },

  // The catch-up build (docs/schemas.md section 3): the chain chunk read,
  // the votes and the report, the join.
  { method: 'POST', path: '/chain-links', maxBytes: 4 * 1024, check: chainLinksCheck },
  { method: 'POST', path: '/ignore-vote', maxBytes: 4 * 1024, check: ignoreVoteCheck },
  { method: 'POST', path: '/proof-of-ignore-vote', maxBytes: 64 * 1024, check: proofOfIgnoreVoteCheck },
  { method: 'POST', path: '/no-answer-report', maxBytes: 4 * 1024, check: noAnswerReportCheck },
  { method: 'POST', path: '/join-request', maxBytes: 4 * 1024, check: joinRequestCheck },
  { method: 'POST', path: '/held-rows', maxBytes: 4 * 1024, check: heldRowsCheck },
  { method: 'POST', path: '/ready', maxBytes: 4 * 1024, check: readyCheck },

  // The catch up of the tables: one page of a holding table as it would be
  // at a tables check's cut, asked by a validator whose tables are off.
  { method: 'POST', path: '/tables-rows', maxBytes: 4 * 1024, check: tablesRowsCheck },
].map(Object.freeze));
