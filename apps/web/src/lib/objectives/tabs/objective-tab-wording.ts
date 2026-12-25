import type { ObjectiveTabKey } from '#lib/objectives/tabs/objective-tab-types.ts';

/** What the Objective page's tabs are called. */
export class ObjectiveTabWording {
  static readonly LABELS = {
    overview: 'Overview',
    mission: 'Mission',
    work: 'Work',
    artifacts: 'Artifacts',
    notes: 'Notes',
  } satisfies Record<ObjectiveTabKey, string>;
}
