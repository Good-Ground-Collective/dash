import { z } from 'zod';
import { missionRepositorySchema } from '#lib/api/objective-missions/objective-mission-contracts.ts';

/** Only the exact word opens the local network; anything else is left out of the request. */
export const networkChoiceSchema = z.preprocess(
  (value) => (value === 'local' ? value : undefined),
  z.literal('local').optional(),
);

/** An id the form leaves empty, so that Mission Control picks. */
export const chosenIdSchema = z.preprocess(
  (value) => value || undefined,
  z.uuid().optional(),
);

/** A repository the form leaves empty, or doesn't post, is left out of the request. */
export const chosenRepositorySchema = z.preprocess(
  (value) => value || undefined,
  missionRepositorySchema.optional(),
);
