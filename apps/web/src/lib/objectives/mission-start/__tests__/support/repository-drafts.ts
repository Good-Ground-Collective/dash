import { HeldStarts } from '#lib/objectives/mission-start/__tests__/support/held-starts.ts';
import { MissionStartDrafts } from '#lib/objectives/mission-start/__tests__/support/mission-start-drafts.ts';

/** A draft with a reviewer, whose first readiness question said a repository has to be picked. */
export class RepositoryDrafts {
  static async unpicked() {
    const starts = new HeldStarts();
    const draft = MissionStartDrafts.goodie(starts);
    draft.addLogin('ada');
    const asked = draft.check();
    starts.answerRepository(0);
    await asked;
    return { draft, starts };
  }
}
