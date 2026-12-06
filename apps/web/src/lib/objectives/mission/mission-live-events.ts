import { z } from 'zod';
import type { LiveEventDefinition } from '#lib/live/live-event-stream.ts';

/** The mission event on Mission Control's `/events`: a newer snapshot of a mission was stored. */
export class MissionLiveEvents {
  static readonly UPDATED: LiveEventDefinition<{
    repository: string;
    kind: string;
    id: string;
  }> = {
    name: 'mission.updated',
    schema: z.object({
      repository: z.string(),
      kind: z.string().min(1),
      id: z.string().min(1),
    }),
  };
}
