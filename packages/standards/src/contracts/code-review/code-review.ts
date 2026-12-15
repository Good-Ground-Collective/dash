import { z } from 'zod';

import { WireKeys } from '#src/contracts/wire-keys.js';
import { ContractDefinition } from '#src/contracts/contract-definition.js';
import {
  reviewFields,
  reviewNewFindingSchema,
  reviewPriorFindingSchema,
} from '#src/contracts/code-review/review-fields.js';

/** The review a reviewer emits and `remediate-review` reads: findings on a head commit, and the verdict on the findings raised before. It is the shape flight-rules writes today, so unknown fields are rejected. */
export const codeReview = new ContractDefinition({
  name: 'code-review',
  version: '1.0',
  schema: WireKeys.strictObject({
    ...reviewFields,
    findings: z.array(reviewNewFindingSchema),
    prior_findings: z.array(reviewPriorFindingSchema),
  }),
});

export type CodeReview = z.infer<typeof codeReview.schema>;
export type CodeReviewFinding = CodeReview['findings'][number];
export type CodeReviewPriorFinding = CodeReview['priorFindings'][number];
