import { z } from 'zod';

import { missionMemory } from '#src/contracts/mission-memory/mission-memory.js';
import { missionNoteKinds } from '#src/messages/mission/mission-vocabulary.js';
import { ToolDefinition } from '#src/tools/tool-definition.js';

/** Whether the mission's notes could be read. */
export const recallStatuses = ['found', 'unavailable'] as const;

/** Why the notes could not be read: no bench is running, the session runs no mission, or the bench has not fetched them yet. */
export const recallUnavailableReasons = [
  'no-bench',
  'no-mission',
  'not-fetched-yet',
] as const;

/** Reads the notes kept for the mission, from the copy the bench holds. */
export const recall = new ToolDefinition({
  name: 'recall',
  version: '1.0',
  input: z.object({
    kind: z
      .enum(missionNoteKinds)
      .optional()
      .describe('Read only this kind of note.'),
  }),
  output: z.object({
    status: z
      .enum(recallStatuses)
      .describe(
        '`found` when the notes were read. `unavailable` when they could not be, with the `reason`.',
      ),
    fetchedAt: z.iso
      .datetime()
      .optional()
      .describe(
        'Set when `status` is `found`; when the bench fetched the notes.',
      ),
    memory: missionMemory.schema
      .optional()
      .describe('Set when `status` is `found`; the notes.'),
    reason: z
      .enum(recallUnavailableReasons)
      .optional()
      .describe('Set when `status` is `unavailable`; why.'),
  }),
});

export type RecallInput = z.input<typeof recall.input>;

export type RecallOutput = z.infer<typeof recall.output>;
