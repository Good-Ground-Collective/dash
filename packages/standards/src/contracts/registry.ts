import { codeReview } from '#src/contracts/code-review/code-review.js';
import { codeReviewTransport } from '#src/contracts/code-review/code-review-transport.js';
import { evidenceManifest } from '#src/contracts/evidence-manifest.js';
import { missionMemory } from '#src/contracts/mission-memory/mission-memory.js';
import { refusedNote } from '#src/contracts/mission-memory/refused-note.js';
import { stackFile } from '#src/contracts/stack-file/stack-file.js';
import { subagentStatus } from '#src/contracts/subagent-status.js';

/** Every contract with its current schema and version. The JSON Schema generator walks this list. */
export const contractRegistry = [
  codeReview,
  codeReviewTransport,
  subagentStatus,
  evidenceManifest,
  missionMemory,
  refusedNote,
  stackFile,
] as const;

export type RegisteredContract = (typeof contractRegistry)[number];
