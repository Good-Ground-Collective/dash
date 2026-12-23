import { DBOS } from '@dbos-inc/dbos-sdk';
import { z } from 'zod';

import {
  claudeTokensUpdatedEventSchema,
  claudeTokensUpdatedEventType,
} from '#src/agent-profiles/contracts/claude-tokens-live-events.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';

const liveClaudeTokenUpdatesPropsSchema = z.object({
  liveEvents: z.custom<LiveEvents>(),
});

/** Tells an owner's open settings pages that one of their Claude tokens changed, so they read them again. */
export interface ClaudeTokenUpdates {
  /** Call it after the change has committed. A failed publish is logged and never thrown. */
  announce(props: { userId: string; claudeTokenId: string }): void;
}

export class LiveClaudeTokenUpdates implements ClaudeTokenUpdates {
  private readonly liveEvents: LiveEvents;

  constructor(props: z.input<typeof liveClaudeTokenUpdatesPropsSchema>) {
    this.liveEvents = liveClaudeTokenUpdatesPropsSchema.parse(props).liveEvents;
  }

  announce(props: { userId: string; claudeTokenId: string }): void {
    try {
      this.liveEvents.publish({
        type: claudeTokensUpdatedEventType,
        audience: { kind: 'person', userId: props.userId },
        data: claudeTokensUpdatedEventSchema.parse({
          id: props.claudeTokenId,
        }),
      });
    } catch (error) {
      DBOS.logger.warn(
        `Could not announce a change to Claude token ${props.claudeTokenId}: ${String(error)}`,
      );
    }
  }
}
