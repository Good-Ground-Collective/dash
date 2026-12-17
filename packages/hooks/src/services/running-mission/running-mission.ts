import { z } from 'zod';

import { missionKindSchema } from '#src/services/mission-scope/mission-scope-record.js';
import { hookHarnessSchema } from '#src/contracts/hook-harness.js';

/** A mission a session is running: the session, the scope it runs over and when it began. */
export const runningMissionSchema = z.object({
  sessionId: z.string().min(1),
  harness: hookHarnessSchema,
  scope: missionKindSchema,
  id: z.string().min(1),
  startedAt: z.string().min(1),
});

export type RunningMission = z.output<typeof runningMissionSchema>;
