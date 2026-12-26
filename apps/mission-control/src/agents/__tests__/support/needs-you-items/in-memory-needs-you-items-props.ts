import { z } from 'zod';

import type { InMemoryAgentRecords } from '#src/agents/__tests__/support/in-memory-agent-records.ts';
import type { ArtifactCardSource } from '#src/agents/repositories/needs-you-items/__tests__/support/in-memory-artifact-card-items.ts';
import type { ItemAskLookup } from '#src/agents/repositories/needs-you-items/__tests__/support/in-memory-item-asks.ts';

export const inMemoryNeedsYouItemsPropsSchema = z
  .object({
    records: z
      .custom<InMemoryAgentRecords>()
      .optional()
      .describe(
        'Where a subagent’s session is looked up, to refuse an item once that session has ended.',
      ),
    asks: z
      .custom<ItemAskLookup>()
      .optional()
      .describe(
        'Where the questions an item asks are looked up, as the Drizzle listing joins them from stored questions.',
      ),
    artifacts: z
      .custom<ArtifactCardSource>()
      .optional()
      .describe('Where the title of an artifact to look at card is read.'),
  })
  .default({});
