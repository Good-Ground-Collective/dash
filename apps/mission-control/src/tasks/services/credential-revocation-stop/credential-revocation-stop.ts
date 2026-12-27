import { z } from 'zod';

import type {
  AnnounceRevocation,
  RevokedCredentialRuns,
  RevokedLoan,
} from '#src/agent-profiles/contracts/revoked-credential-runs.ts';
import type { UnlinkedAccountRuns } from '#src/connections/contracts/account-unlink/unlinked-account-runs.ts';
import type {
  Database,
  Transaction,
} from '#src/platform/services/database/database.ts';
import type { Task } from '#src/tasks/contracts/task.ts';
import {
  DrizzleRevokedRunRepository,
  type RevokedRunRepository,
} from '#src/tasks/repositories/revoked-runs/revoked-run-repository.ts';
import type { TaskAnnouncements } from '#src/tasks/services/task-announcements/task-announcements.ts';

const storedCredentialRevocationStopPropsSchema = z.object({
  runs: z.custom<RevokedRunRepository>(),
  announcements: z.custom<TaskAnnouncements>(),
});

/**
 * Stops the runs holding a credential that is taken away, by marking them: each bench hears on its
 * next renewal or update, and loses the run within one lease if it goes on. Only held runs are
 * marked. Queued and resumable work chooses its credentials again when it is next claimed.
 */
export interface CredentialRevocationStop
  extends RevokedCredentialRuns, UnlinkedAccountRuns {}

export class StoredCredentialRevocationStop implements CredentialRevocationStop {
  private readonly runs: RevokedRunRepository;
  private readonly announcements: TaskAnnouncements;

  constructor(
    props: z.input<typeof storedCredentialRevocationStopPropsSchema>,
  ) {
    const parsed = storedCredentialRevocationStopPropsSchema.parse(props);
    this.runs = parsed.runs;
    this.announcements = parsed.announcements;
  }

  async revokeTokens(props: {
    transaction: Transaction;
    claudeTokenIds: readonly string[];
    loan?: RevokedLoan;
  }): Promise<AnnounceRevocation> {
    const now = new Date();
    return this.announcing(
      await this.runs.markOnTokens({ ...props, now }),
      now,
    );
  }

  async revokeAgentGithub(props: {
    agentProfileId: string;
    transaction?: Transaction;
    claimedBy?: Date;
  }): Promise<AnnounceRevocation> {
    const now = new Date();
    return this.announcing(await this.runs.markOfAgent({ ...props, now }), now);
  }

  async revokeGithubLink(props: {
    userId: string;
    transaction?: Transaction;
    claimedBy?: Date;
  }): Promise<AnnounceRevocation> {
    const now = new Date();
    return this.announcing(
      await this.runs.markPersonal({ ...props, now }),
      now,
    );
  }

  private announcing(marked: Task[], now: Date): AnnounceRevocation {
    return async () => {
      for (const task of marked) {
        await this.announcements.announce({ task, now });
      }
    };
  }

  /** The stop over `database`, announcing what it marks. */
  static on(props: {
    database: Database;
    announcements: TaskAnnouncements;
  }): StoredCredentialRevocationStop {
    return new StoredCredentialRevocationStop({
      runs: new DrizzleRevokedRunRepository({ database: props.database }),
      announcements: props.announcements,
    });
  }
}
