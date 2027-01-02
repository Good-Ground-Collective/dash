import { HeldStarts } from '#lib/objectives/mission-start/__tests__/support/held-starts.ts';
import { MissionStartDrafts } from '#lib/objectives/mission-start/__tests__/support/mission-start-drafts.ts';

/** A draft with a reviewer, whose first readiness question was answered with a `host` check. */
export class HostDrafts {
  static async answered(status: 'pass' | 'warn' | 'fail') {
    const starts = new HeldStarts();
    const draft = MissionStartDrafts.goodie(starts);
    draft.addLogin('ada');
    const asked = draft.check();
    starts.answerHost(0, status);
    await asked;
    return { draft, starts };
  }

  static async confirmed() {
    const held = await HostDrafts.answered('warn');
    held.draft.confirmHost(true);
    return held;
  }
}
