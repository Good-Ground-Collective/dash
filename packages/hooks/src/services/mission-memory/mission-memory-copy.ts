import {
  missionMemory,
  missionScopeKeySchema,
} from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

/** What the bench daemon keeps in `mission-memory/<name>.json`: the recall set and the answer it was fetched with. */
export const missionMemoryCopySchema = z.object({
  fetchedAt: z.iso.datetime(),
  scope: missionScopeKeySchema,
  etag: z.string(),
  memory: missionMemory.schema,
});

export type MissionMemoryCopy = z.output<typeof missionMemoryCopySchema>;
