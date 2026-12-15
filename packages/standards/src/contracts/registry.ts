import { codeReview } from '#src/contracts/code-review/code-review.js';
import { codeReviewTransport } from '#src/contracts/code-review/code-review-transport.js';
import { evidenceManifest } from '#src/contracts/evidence-manifest.js';
import { subagentStatus } from '#src/contracts/subagent-status.js';

/** Every contract with its current schema and version. The JSON Schema generator walks this list. */
export const contractRegistry = [
  codeReview,
  codeReviewTransport,
  subagentStatus,
  evidenceManifest,
] as const;

export type RegisteredContract = (typeof contractRegistry)[number];
