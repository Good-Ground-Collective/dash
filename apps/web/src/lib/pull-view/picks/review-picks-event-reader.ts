import {
  type ReviewPicksReadyEvent,
  reviewPicksReadyEventSchema,
} from '#lib/api/review-picks/review-picks-contracts.ts';
import type { LiveEventDefinition } from '#lib/live/live-event-stream.ts';

/** The `review-picks.ready` event on Mission Control's live events, sent to the person who asked for a new run. */
export class ReviewPicksEventReader {
  static readonly READY: LiveEventDefinition<ReviewPicksReadyEvent> = {
    name: 'review-picks.ready',
    schema: reviewPicksReadyEventSchema,
  };
}
