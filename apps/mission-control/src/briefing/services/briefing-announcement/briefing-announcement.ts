import { z } from 'zod';

import {
  type BriefingProgressEvent,
  type BriefingReadyEvent,
  briefingProgressEventSchema,
  briefingReadyEventSchema,
} from '#src/briefing/contracts/briefings.ts';
import type { BriefingOwner } from '#src/briefing/repositories/briefings/briefing-repository.ts';
import type { LiveEventAudience } from '#src/live/contracts/live-event.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';

const liveBriefingAnnouncementPropsSchema = z.object({
  liveEvents: z.custom<LiveEvents>(),
});

/** Tells a person how their run in one workspace is going. Only their clients acting in that workspace are told. */
export interface BriefingAnnouncement {
  progress(owner: BriefingOwner, event: BriefingProgressEvent): void;
  ready(owner: BriefingOwner, event: BriefingReadyEvent): void;
}

export class LiveBriefingAnnouncement implements BriefingAnnouncement {
  private readonly liveEvents: LiveEvents;

  constructor(props: z.input<typeof liveBriefingAnnouncementPropsSchema>) {
    this.liveEvents =
      liveBriefingAnnouncementPropsSchema.parse(props).liveEvents;
  }

  progress(owner: BriefingOwner, event: BriefingProgressEvent): void {
    this.liveEvents.publish({
      type: 'briefing.progress',
      audience: this.audienceOf(owner),
      data: briefingProgressEventSchema.parse(event),
    });
  }

  ready(owner: BriefingOwner, event: BriefingReadyEvent): void {
    this.liveEvents.publish({
      type: 'briefing.ready',
      audience: this.audienceOf(owner),
      data: briefingReadyEventSchema.parse(event),
    });
  }

  private audienceOf(owner: BriefingOwner): LiveEventAudience {
    return {
      kind: 'person',
      userId: owner.userId,
      workspaceId: owner.workspaceId,
    };
  }
}
