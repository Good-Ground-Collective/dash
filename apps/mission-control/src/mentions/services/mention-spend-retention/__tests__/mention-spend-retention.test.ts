import { describe, expect, it } from 'vitest';

import { MentionSpendRetentionNotRegisteredError } from '#src/mentions/errors.ts';
import { DbosMentionSpendRetention } from '#src/mentions/services/mention-spend-retention/mention-spend-retention.ts';
import { WorkspacesADayApart } from '#src/spend/__tests__/support/retention-workspaces.ts';

class Retentions {
  static over(asked: { workspaceId: string; cutoff: Date }[]) {
    return new DbosMentionSpendRetention({
      spend: {
        async deleteSpentBefore(props) {
          asked.push(props);
          return 1;
        },
      },
      ...WorkspacesADayApart.deployment(),
    });
  }
}

describe('DbosMentionSpendRetention', () => {
  it('cuts each workspace at the start of its previous budget month', async () => {
    const asked: { workspaceId: string; cutoff: Date }[] = [];

    await expect(
      Retentions.over(asked).prune({ now: WorkspacesADayApart.AT_THE_TURN }),
    ).resolves.toBe(2);
    expect(asked).toEqual([
      {
        workspaceId: WorkspacesADayApart.AHEAD,
        cutoff: WorkspacesADayApart.AHEAD_KEEPS_FROM,
      },
      {
        workspaceId: WorkspacesADayApart.BEHIND,
        cutoff: WorkspacesADayApart.BEHIND_KEEPS_FROM,
      },
    ]);
  });

  it('refuses to schedule before its workflow is registered', async () => {
    await expect(Retentions.over([]).activate()).rejects.toThrow(
      MentionSpendRetentionNotRegisteredError,
    );
  });
});
