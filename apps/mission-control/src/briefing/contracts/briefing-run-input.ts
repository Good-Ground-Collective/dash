import { z } from 'zod';

import { briefingTriggerSchema } from '#src/briefing/contracts/briefings.ts';

/** The input of a queued run, `[userId, workspaceId, trigger]`. */
export const briefingRunInputSchema = z
  .tuple([z.string(), z.string(), briefingTriggerSchema])
  .transform(([userId, workspaceId, trigger]) => ({
    userId,
    workspaceId,
    trigger,
  }));
