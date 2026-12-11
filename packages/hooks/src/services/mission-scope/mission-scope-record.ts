import { missionScopeKindSchema } from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import { hookHarnessSchema } from '#src/contracts/hook-harness.js';

/** What a mission runs over: the standards' scope kinds. */
export const missionKindSchema = missionScopeKindSchema;

export type MissionKind = z.output<typeof missionKindSchema>;

/** What the forwarders read from `missions/<sessionId>.json` to report a session's mission. */
export const missionScopeRecordSchema = z.object({
  sessionId: z.string().min(1),
  harness: hookHarnessSchema,
  kind: missionKindSchema,
  id: z.string().min(1),
  cwd: z
    .string()
    .min(1)
    .describe(
      'The directory the mission was started in, where `flight-rules mission status` reads its tracker configuration from.',
    ),
  repository: z
    .string()
    .min(1)
    .optional()
    .describe(
      '`owner/name` of the `origin` remote; omitted when the directory is not a git checkout with one.',
    ),
  startedAt: z.iso.datetime(),
});

export type MissionScopeRecord = z.output<typeof missionScopeRecordSchema>;
