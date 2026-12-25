import { z } from 'zod';

/** Sent to every open browser once a read has stored a connection's objectives, so they show them without a reload. */
export const objectivesSyncedEventType = 'objectives.synced';

export const objectivesSyncedEventSchema = z.object({
  connectionId: z
    .string()
    .min(1)
    .describe('The connection whose objectives were read'),
});

/**
 * Sent to every open browser once a workspace's overlay or orphan has changed, so the other
 * members' pages show it without a reload.
 */
export const objectivesOverlayChangedEventType = 'objectives.overlay-changed';

export const objectivesOverlayChangedEventSchema = z.object({
  nodeId: z
    .string()
    .min(1)
    .describe('The initiative or epic whose overlay or orphan changed'),
});
