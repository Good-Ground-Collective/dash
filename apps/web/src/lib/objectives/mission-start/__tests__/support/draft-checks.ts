import type { HeldStarts } from '#lib/objectives/mission-start/__tests__/support/held-starts.ts';
import type { MissionStartDraftSvelte } from '#lib/objectives/mission-start/mission-start-draft.svelte.ts';
import { vi } from 'vitest';

/** Readiness checks of a draft, asked and settled in one step. */
export class DraftChecks {
  static async answered(
    draft: MissionStartDraftSvelte,
    answer: () => void,
  ): Promise<void> {
    const asked = draft.check();
    answer();
    await asked;
  }

  /** Rejects the new question, with the warning that follows silenced. */
  static failed(
    draft: MissionStartDraftSvelte,
    starts: HeldStarts,
  ): Promise<void> {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    return DraftChecks.answered(draft, () =>
      starts.questions.at(-1)?.reject(new Error('down')),
    );
  }
}
