import { z } from 'zod';
import type { LiveEventDefinition } from '#lib/live/live-event-stream.ts';

/** The Claude token event on Mission Control's `/events`, sent to the token's owner: one of their tokens or its loans changed. */
export class ClaudeTokensLiveEvents {
  static readonly UPDATED: LiveEventDefinition<{ id: string }> = {
    name: 'claude-tokens.updated',
    schema: z.object({ id: z.uuid() }),
  };
}
