import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, inject, vi } from 'vitest';

import type { RevokedCredentialRuns } from '#src/agent-profiles/contracts/revoked-credential-runs.ts';
import type { ClaudeTokenSelection } from '#src/agent-profiles/services/claude-token-selection/claude-token-selection.ts';
import type { UnlinkedAccountRuns } from '#src/connections/contracts/account-unlink/unlinked-account-runs.ts';
import { RevocationTriggers } from '#src/tasks/__tests__/support/revocation/revocation-triggers.ts';
import { RecordedTaskChanges } from '#src/tasks/__tests__/support/services/recorded-task-changes.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import { TasksDatabase } from '#src/tasks/__tests__/support/tasks-database.ts';
import type { NewTask, Task } from '#src/tasks/contracts/task.ts';
import type { TaskClaimResult } from '#src/tasks/contracts/task-operations.ts';
import { DrizzleRevokedRunRepository } from '#src/tasks/repositories/revoked-runs/revoked-run-repository.ts';
import { DrizzleTaskRepository } from '#src/tasks/repositories/tasks/task-repository.ts';
import { StoredCredentialRevocationStop } from '#src/tasks/services/credential-revocation-stop/credential-revocation-stop.ts';
import { ThreadedTaskAnnouncements } from '#src/tasks/services/task-announcements/task-announcements.ts';
import { ListenedTaskChanges } from '#src/tasks/services/task-changes/task-changes.ts';

type Runs = RevokedCredentialRuns & UnlinkedAccountRuns;

/** The real revocation triggers and claims over a database of their own, emptied before each case. */
export class RevocationWorld {
  heard = new RecordedTaskChanges();
  /** What the triggers stop runs through; a test may wrap it to hold a revocation open. */
  runs!: Runs;
  stop!: StoredCredentialRevocationStop;
  announcements!: ThreadedTaskAnnouncements;
  triggers!: RevocationTriggers;
  private opened: TasksDatabase | undefined;

  get store(): TasksDatabase {
    if (this.opened === undefined) {
      throw new TypeError('Set DASH_TEST_DATABASE_URL to run these tests');
    }
    return this.opened;
  }

  /** Queues a task and has its bench claim it now. */
  async claimed(changes: Partial<NewTask> = {}): Promise<Task> {
    const task = await TaskQueueing.queue(this.store, changes);
    return this.claimedAgain(task);
  }

  async claimedAgain(task: Task): Promise<Task> {
    const result = await this.claim(task);
    if (result.kind !== 'claimed') {
      throw new TypeError(`The claim came to ${result.kind}`);
    }
    return result.task;
  }

  claim(task: Task, tasks = this.store.tasks): Promise<TaskClaimResult> {
    return tasks.claim({
      workspaceId: task.workspaceId,
      benchId: task.benchId ?? taskIds.deskBench,
      taskId: task.id,
      now: new Date(),
    });
  }

  /** A claim that waits at `hold`, holding its task, before or after it takes the tokens. */
  claimPausedAt(
    task: Task,
    moment: 'before the tokens' | 'after the tokens',
    hold: () => Promise<void>,
  ): Promise<TaskClaimResult> {
    const { selection } = this.store.claudeTokens;
    const paused = async <Picked>(pick: () => Promise<Picked>) => {
      if (moment === 'before the tokens') {
        await hold();
        return pick();
      }
      const picked = await pick();
      await hold();
      return picked;
    };
    const claudeTokens: Pick<ClaudeTokenSelection, 'choose' | 'chooseOwn'> = {
      choose: (props) => paused(() => selection.choose(props)),
      chooseOwn: (props) => paused(() => selection.chooseOwn(props)),
    };
    return this.claim(
      task,
      new DrizzleTaskRepository({
        database: this.store.database,
        claudeTokens,
      }),
    );
  }

  /** Has every revocation of the kind wait at `hold` once it has marked, with its transaction open. */
  holdRevocations(hold: () => Promise<void>): void {
    const { stop } = this;
    const held = async <Done>(done: Promise<Done>, open: boolean) => {
      const result = await done;
      if (open) {
        await hold();
      }
      return result;
    };
    this.runs = {
      revokeTokens: (props) => held(stop.revokeTokens(props), true),
      revokeAgentGithub: (props) =>
        held(stop.revokeAgentGithub(props), props.transaction !== undefined),
      revokeGithubLink: (props) =>
        held(stop.revokeGithubLink(props), props.transaction !== undefined),
    };
  }

  /** Resolves once `connections` of those to the database wait for a lock another holds. */
  async blocked(connections = 1): Promise<void> {
    await vi.waitFor(async () => {
      const { rows } = await this.store.database.system.execute(
        sql`select count(*)::int as "waiting" from pg_stat_activity where datname = current_database() and cardinality(pg_blocking_pids(pid)) > 0`,
      );
      if (Number(rows[0]?.['waiting']) < connections) {
        throw new TypeError('Nothing waits for a lock yet');
      }
    }, 4000);
  }

  async stored(task: Task): Promise<Task> {
    const found = await this.store.tasks.find({
      workspaceId: task.workspaceId,
      taskId: task.id,
    });
    if (found === null) {
      throw new TypeError('The task is gone');
    }
    return found;
  }

  private async reset(): Promise<void> {
    await this.store.reset();
    const changes = new ListenedTaskChanges();
    this.heard = new RecordedTaskChanges();
    changes.listen(this.heard);
    this.announcements = new ThreadedTaskAnnouncements({
      threads: this.store.threads,
      changes,
    });
    this.stop = new StoredCredentialRevocationStop({
      runs: new DrizzleRevokedRunRepository({ database: this.store.database }),
      announcements: this.announcements,
    });
    this.runs = this.stop;
    this.triggers = new RevocationTriggers({
      store: this.store,
      runs: () => this.runs,
    });
  }

  /** Opens `name` for the suite that calls this. */
  static use(name: string): RevocationWorld {
    const world = new RevocationWorld();
    const serverUrl = inject('databaseUrl');
    beforeAll(async () => {
      if (serverUrl !== null) {
        world.opened = await TasksDatabase.open({ serverUrl, name });
      }
    });
    afterAll(async () => {
      await world.opened?.close();
    });
    beforeEach(async () => {
      if (world.opened !== undefined) {
        await world.reset();
      }
    });
    return world;
  }
}
