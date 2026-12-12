import { z } from 'zod';

import {
  missionClonePathLength,
  missionPolicyModes,
  missionRepositoryEntryLength,
  missionRepositorySignals,
  missionWarningLength,
} from '#src/messages/mission/mission-vocabulary.js';

/** Where one repository's pull requests and merge policy were read from. */
export const missionRepositorySchema = z.object({
  repository: z.string().min(1).max(missionRepositoryEntryLength),
  clonePath: z
    .string()
    .max(missionClonePathLength)
    .nullable()
    .describe(
      'The clone read from; null when the repository has none or several.',
    ),
  signals: z
    .enum(missionRepositorySignals)
    .describe(
      '`unread` when no pull request read was attempted because the repository has no single clone.',
    ),
  policyMode: z
    .enum(missionPolicyModes)
    .nullable()
    .describe('Merge policy mode read from the clone; null when unread.'),
  warning: z
    .string()
    .max(missionWarningLength)
    .nullable()
    .describe(
      'Why the pull request or policy read degraded; null when it did not.',
    ),
});

export type MissionRepository = z.infer<typeof missionRepositorySchema>;
