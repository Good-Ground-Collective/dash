import { describe, expect, it } from 'vitest';

import {
  missionAgentActions,
  missionActions,
  missionBuckets,
  missionMergeBlockerCodes,
  missionReasonCodes,
} from '#src/messages/mission/mission-vocabulary.js';

describe('mission vocabulary', () => {
  it('lists each action, bucket and reason code once', () => {
    for (const list of [
      missionActions,
      missionAgentActions,
      missionBuckets,
      missionMergeBlockerCodes,
      missionReasonCodes,
    ]) {
      expect(new Set(list).size).toBe(list.length);
    }
  });

  it('keeps the agent actions among the actions', () => {
    expect(
      missionAgentActions.every((action) => missionActions.includes(action)),
    ).toBe(true);
  });

  it('holds the merge blockers inside the reason codes, with the ones flight-rules added since', () => {
    expect(missionMergeBlockerCodes).toContain('reviewer-usage-limit');
    expect(missionMergeBlockerCodes).toContain('outdated-threads');
    expect(missionMergeBlockerCodes).toHaveLength(17);
    expect(missionReasonCodes).toEqual(
      expect.arrayContaining([
        ...missionMergeBlockerCodes,
        'other-repository',
        'closed-with-stale-status',
        'epic-complete',
        'wip-limit',
      ]),
    );
  });
});
