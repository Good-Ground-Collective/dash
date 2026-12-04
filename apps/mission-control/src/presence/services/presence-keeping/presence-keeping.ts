import { z } from 'zod';

import type { Presence } from '#src/presence/contracts/presence.ts';
import type { UserPresenceRepository } from '#src/presence/repositories/user-presence/user-presence-repository.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';

const publishingPresenceKeepingPropsSchema = z.object({
  presence: z.custom<UserPresenceRepository>(),
  liveEvents: z.custom<LiveEvents>(),
});

export interface PresenceKeeping {
  /** Whether the person is away. */
  read(props: { userId: string }): Promise<Presence>;
  /** Stores the person's choice and tells their open tabs with `presence.updated`. */
  setAway(props: { userId: string; away: boolean }): Promise<Presence>;
}

export class PublishingPresenceKeeping implements PresenceKeeping {
  private readonly presence: UserPresenceRepository;
  private readonly liveEvents: LiveEvents;

  constructor(props: z.input<typeof publishingPresenceKeepingPropsSchema>) {
    const parsed = publishingPresenceKeepingPropsSchema.parse(props);
    this.presence = parsed.presence;
    this.liveEvents = parsed.liveEvents;
  }

  async read(props: { userId: string }): Promise<Presence> {
    return this.presence.read(props);
  }

  async setAway(props: { userId: string; away: boolean }): Promise<Presence> {
    const stored = await this.presence.setAway(props);

    this.liveEvents.publish({
      type: 'presence.updated',
      audience: { kind: 'person', userId: props.userId },
      data: stored,
    });
    return stored;
  }
}
