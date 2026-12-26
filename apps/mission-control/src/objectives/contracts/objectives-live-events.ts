import { z } from 'zod';

/** Sent to every open browser of the connection's workspace once a read has stored a connection's objectives, so they show them without a reload. */
export const objectivesSyncedEventType = 'objectives.synced';

export const objectivesSyncedEventSchema = z.object({
  connectionId: z
    .string()
    .min(1)
    .describe('The connection whose objectives were read'),
});

/**
 * Sent to a workspace's open browsers once one of its overlays or orphans has changed, so the
 * other members' pages show it without a reload.
 */
export const objectivesOverlayChangedEventType = 'objectives.overlay-changed';

export const objectivesOverlayChangedEventSchema = z.object({
  nodeId: z
    .string()
    .min(1)
    .describe('The initiative or epic whose overlay or orphan changed'),
});

/**
 * Sent to a connection's workspace when any read of it ends, so a member who asked for one
 * learns how it went.
 */
export const objectivesSyncFinishedEventType = 'objectives.sync.finished';

export const objectivesSyncFinishedEventSchema = z.object({
  connectionId: z.string().min(1).describe('The connection that was read'),
  status: z
    .enum(['synced', 'skipped', 'stale', 'failed'])
    .describe(
      '`skipped` when nothing was read, as during a rate-limit pause. `stale` when a newer read had already stored its result.',
    ),
  message: z
    .string()
    .nullable()
    .describe('What to show about the connection, or null when all is well'),
  finishedAt: z.iso.datetime({ offset: true }),
});
