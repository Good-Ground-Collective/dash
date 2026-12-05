import type { LiveEventDefinition } from '#lib/live/live-event-stream.ts';
import {
  type Presence,
  presenceSchema,
} from '#lib/api/presence/presence-contracts.ts';

/** The presence event on Mission Control's `/events`, sent to every tab and device the person has open. */
export class PresenceLiveEvents {
  static readonly UPDATED: LiveEventDefinition<Presence> = {
    name: 'presence.updated',
    schema: presenceSchema,
  };
}
