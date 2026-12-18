import {
  type CodeReview,
  codeReview,
} from '#src/contracts/code-review/code-review.js';
import {
  type CodeReviewTransport,
  codeReviewTransport,
} from '#src/contracts/code-review/code-review-transport.js';
import {
  type ContractValidator,
  ZodContractValidator,
} from '#src/contracts/contract-validator.js';
import {
  type EvidenceManifest,
  evidenceManifest,
} from '#src/contracts/evidence-manifest.js';
import {
  type MissionMemory,
  missionMemory,
} from '#src/contracts/mission-memory/mission-memory.js';
import {
  type RefusedNote,
  refusedNote,
} from '#src/contracts/mission-memory/refused-note.js';
import {
  type SubagentStatus,
  subagentStatus,
} from '#src/contracts/subagent-status.js';

export const codeReviewValidator: ContractValidator<CodeReview> =
  new ZodContractValidator({
    contract: codeReview,
  });

export const codeReviewTransportValidator: ContractValidator<CodeReviewTransport> =
  new ZodContractValidator({
    contract: codeReviewTransport,
  });

export const subagentStatusValidator: ContractValidator<SubagentStatus> =
  new ZodContractValidator({
    contract: subagentStatus,
  });

export const evidenceManifestValidator: ContractValidator<EvidenceManifest> =
  new ZodContractValidator({
    contract: evidenceManifest,
  });

export const missionMemoryValidator: ContractValidator<MissionMemory> =
  new ZodContractValidator({
    contract: missionMemory,
  });

export const refusedNoteValidator: ContractValidator<RefusedNote> =
  new ZodContractValidator({
    contract: refusedNote,
  });

/** Validates a value as a code review. Never throws; a review that follows the contract returns `{ ok: true, value }`. */
export const validateCodeReview =
  codeReviewValidator.validate.bind(codeReviewValidator);

/** Validates a value as a transport review. Never throws. */
export const validateCodeReviewTransport =
  codeReviewTransportValidator.validate.bind(codeReviewTransportValidator);

/** Validates a value as a sub-agent status record. Never throws. */
export const validateSubagentStatus = subagentStatusValidator.validate.bind(
  subagentStatusValidator,
);

/** Validates a value as an evidence manifest. Never throws. */
export const validateEvidenceManifest = evidenceManifestValidator.validate.bind(
  evidenceManifestValidator,
);

/** Validates a value as a mission recall set. Never throws. */
export const validateMissionMemory = missionMemoryValidator.validate.bind(
  missionMemoryValidator,
);

/** Validates a value as a refused-note record. Never throws. */
export const validateRefusedNote =
  refusedNoteValidator.validate.bind(refusedNoteValidator);
