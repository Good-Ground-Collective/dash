import { z } from 'zod';

import { WireKeys } from '#src/contracts/wire-keys.js';
import { ContractDefinition } from '#src/contracts/contract-definition.js';
import {
  reviewActionFields,
  reviewActionLabelSchema,
  reviewDecisionOptionsSchema,
  reviewEvidenceSchema,
  reviewFields,
  reviewInformationLabelSchema,
  reviewLineTextSchema,
  reviewSeveritySchema,
  reviewStoredFindingSchema,
  reviewTextSchema,
  reviewTransitionFields,
  reviewWithdrawalBasisSchema,
} from '#src/contracts/code-review/review-fields.js';

/** The model-facing superset of the code review: fields that depend on a finding's type or a prior finding's status are optional here. A transport review authorizes nothing until it is checked against `code-review`. */
export const codeReviewTransport = new ContractDefinition({
  name: 'code-review-transport',
  version: '1.0',
  schema: WireKeys.strictObject({
    ...reviewFields,
    findings: z.array(
      WireKeys.strictObject({
        ...reviewActionFields,
        type: z.enum(['fix', 'clarify', 'decide']).optional(),
        label: z.enum([
          ...reviewActionLabelSchema.options,
          ...reviewInformationLabelSchema.options,
        ]),
        severity: reviewSeveritySchema.optional(),
        details: reviewTextSchema.optional(),
        resolved_when: reviewTextSchema.optional(),
        decision_owner: reviewLineTextSchema.optional(),
        decision_options: reviewDecisionOptionsSchema.optional(),
      }),
    ),
    prior_findings: z.array(
      WireKeys.strictObject({
        ...reviewTransitionFields,
        status: z.enum(['resolved', 'still_open', 'withdrawn']),
        evidence: z.array(reviewEvidenceSchema).optional(),
        withdrawal_basis: reviewWithdrawalBasisSchema.optional(),
        updated_finding: reviewStoredFindingSchema.optional(),
      }),
    ),
  }),
});

export type CodeReviewTransport = z.infer<typeof codeReviewTransport.schema>;
