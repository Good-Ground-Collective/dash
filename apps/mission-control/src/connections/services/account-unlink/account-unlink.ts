import { z } from 'zod';

import type { UnlinkedAccountRuns } from '#src/connections/contracts/account-unlink/unlinked-account-runs.ts';
import type { OwnedConnections } from '#src/connections/services/owned-connections/owned-connections.ts';

const runStoppingAccountUnlinkPropsSchema = z.object({
  connections: z.custom<Pick<OwnedConnections, 'unlink'>>(),
  runs: z.custom<() => UnlinkedAccountRuns>(),
});

export interface AccountUnlink {
  /** Unlinks the person's provider account and stops the runs reaching it as them. Changes and stops nothing when none was linked. */
  unlink(props: { userId: string }): Promise<void>;
}

/**
 * Marks the person's runs with the removal, and again once it is committed, since a claim takes
 * no lock on the link and may have read it meanwhile.
 */
export class RunStoppingAccountUnlink implements AccountUnlink {
  private readonly connections: Pick<OwnedConnections, 'unlink'>;
  private readonly runs: () => UnlinkedAccountRuns;

  constructor(props: z.input<typeof runStoppingAccountUnlinkPropsSchema>) {
    const parsed = runStoppingAccountUnlinkPropsSchema.parse(props);
    this.connections = parsed.connections;
    this.runs = parsed.runs;
  }

  async unlink(props: { userId: string }): Promise<void> {
    const { userId } = props;
    let announceMarked = async () => {};
    const removed = await this.connections.unlink({
      userId,
      withdraw: async (transaction) => {
        announceMarked = await this.runs().revokeGithubLink({
          userId,
          transaction,
        });
      },
    });
    if (!removed) {
      return;
    }

    const announceLate = await this.runs().revokeGithubLink({
      userId,
      claimedBy: new Date(),
    });
    await announceMarked();
    await announceLate();
  }
}
