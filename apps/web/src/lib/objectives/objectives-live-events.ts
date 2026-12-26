import { z } from 'zod';
import type { LiveEventDefinition } from '#lib/live/live-event-stream.ts';

/** The objectives events on Mission Control's `/events`: a read just stored a connection's objectives, or a member changed an overlay. */
export class ObjectivesLiveEvents {
  static readonly SYNCED: LiveEventDefinition<{ connectionId: string }> = {
    name: 'objectives.synced',
    schema: z.object({ connectionId: z.string().min(1) }),
  };

  static readonly OVERLAY_CHANGED: LiveEventDefinition<{ nodeId: string }> = {
    name: 'objectives.overlay-changed',
    schema: z.object({ nodeId: z.string().min(1) }),
  };
}
