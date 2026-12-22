import { z } from 'zod';

import { hookHarnessSchema } from '#src/contracts/hook-harness.js';
import { jsonLineSchema } from '#src/contracts/json-line.js';
import { missionKindSchema } from '#src/services/mission-scope/mission-scope-record.js';

/** The parts of a flight-rules marker file Dash reads, parsed from the file's text. */
export const flightRulesMarkerSchema = jsonLineSchema.pipe(
  z.object({
    v: z.literal(1),
    harness: hookHarnessSchema,
    sessionId: z.string().min(1),
    scope: missionKindSchema,
    id: z.string().min(1),
    startedAt: z.string().min(1),
    trackerIdentity: z.string().optional().catch(undefined),
  }),
);

/** A `github:owner/repo` tracker identity, reduced to `owner/repo`; any other identity fails to parse. */
export const githubTrackerRepositorySchema = z
  .string()
  .regex(/^github:[^\s/:]+\/[^\s/:]+$/)
  .transform((identity) => identity.slice('github:'.length));
