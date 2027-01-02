import { z } from 'zod';
import type { LiveEventDefinition } from '#lib/live/live-event-stream.ts';

const syncFinishedSchema = z.object({
  connectionId: z.string().min(1),
  status: z.enum(['synced', 'skipped', 'stale', 'failed']),
  message: z.string().nullable(),
  finishedAt: z.coerce.date(),
});

export type ObjectiveSyncFinished = z.infer<typeof syncFinishedSchema>;

/**
 * The objectives events on Mission Control's `/events`: a read stored a connection's objectives,
 * a read of a connection ended, stored or not, or a member changed an overlay.
 */
export class ObjectivesLiveEvents {
  static readonly SYNCED: LiveEventDefinition<{ connectionId: string }> = {
    name: 'objectives.synced',
    schema: z.object({ connectionId: z.string().min(1) }),
  };

  static readonly SYNC_FINISHED: LiveEventDefinition<ObjectiveSyncFinished> = {
    name: 'objectives.sync.finished',
    schema: syncFinishedSchema,
  };

  static readonly OVERLAY_CHANGED: LiveEventDefinition<{ nodeId: string }> = {
    name: 'objectives.overlay-changed',
    schema: z.object({ nodeId: z.string().min(1) }),
  };

  /**
   * The synced event for one connection. It keeps the `objectives.synced` name, and its schema
   * rejects other connections' events.
   */
  static syncedFor(
    connectionId: string,
  ): LiveEventDefinition<{ connectionId: string }> {
    return {
      name: ObjectivesLiveEvents.SYNCED.name,
      schema: ObjectivesLiveEvents.SYNCED.schema.refine(
        (synced) => synced.connectionId === connectionId,
      ),
    };
  }
}
