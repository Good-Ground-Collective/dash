import type { MissionReadinessCheck } from '#lib/api/objective-missions/objective-mission-contracts.ts';
import { HeldStarts } from '#lib/objectives/mission-start/__tests__/support/held-starts.ts';
import { MissionStartDrafts } from '#lib/objectives/mission-start/__tests__/support/mission-start-drafts.ts';
import { RecordedObjectiveSync } from '#lib/objectives/mission-start/__tests__/support/recorded-objective-sync.ts';

/** A draft whose readiness questions are answered with a ticket row. */
export class TicketDrafts {
  static held() {
    const starts = new HeldStarts();
    const sync = new RecordedObjectiveSync({});
    return { starts, sync, draft: MissionStartDrafts.goodie(starts, sync) };
  }

  static async answered(
    status: MissionReadinessCheck['status'],
    helps?: boolean,
  ) {
    const held = TicketDrafts.held();
    const asked = held.draft.check();
    held.starts.answerTickets(0, status, helps);
    await asked;
    return held;
  }
}
