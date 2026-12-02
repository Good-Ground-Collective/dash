import { DBOS } from '@dbos-inc/dbos-sdk';
import pg from 'pg';
import { z } from 'zod';

import { MentionsDatabase } from '#src/mentions/__tests__/support/mentions-database.ts';
import { ScriptedMentionSync } from '#src/mentions/__tests__/support/scripted-mention-sync.ts';
import {
  MentionWorkflows,
  mentionSyncScheduleName,
} from '#src/mentions/services/mention-workflows/mention-workflows.ts';
import { DbosWorkflowRuntime } from '#src/platform/services/workflows/workflow-runtime.ts';

const dbosMentionsFixturePropsSchema = z.object({
  databaseUrl: z.url(),
  name: z.string().min(1),
});

const tenMinutesMilliseconds = 10 * 60 * 1000;

/**
 * The mention workflows on the real DBOS runtime over a disposable database, reading through
 * a scripted sync. Ticks of the schedule are backfilled at times the test chooses, so the
 * schedule's own clock never fires.
 */
export class DbosMentionsFixture {
  readonly sync = new ScriptedMentionSync();
  private readonly props: z.output<typeof dbosMentionsFixturePropsSchema>;
  private store: MentionsDatabase | undefined;
  private runtime: DbosWorkflowRuntime | undefined;
  private lastTickAt = new Date('2026-11-30T10:00:00Z');

  constructor(props: z.input<typeof dbosMentionsFixturePropsSchema>) {
    this.props = dbosMentionsFixturePropsSchema.parse(props);
  }

  async launch(): Promise<void> {
    const server = new pg.Client({ connectionString: this.props.databaseUrl });
    await server.connect();
    try {
      await server.query(
        `drop database if exists "${this.props.name}" with (force)`,
      );
    } finally {
      await server.end();
    }
    this.store = await MentionsDatabase.open({
      serverUrl: this.props.databaseUrl,
      name: this.props.name,
    });

    const workflows = new MentionWorkflows({ sync: this.sync });
    workflows.registerWorkflows();

    const url = new URL(this.props.databaseUrl);
    url.pathname = `/${this.props.name}`;
    this.runtime = new DbosWorkflowRuntime({
      databaseUrl: url.toString(),
      logLevel: 'error',
    });
    await this.runtime.launch();
    await workflows.activate();
    await DBOS.pauseSchedule(mentionSyncScheduleName);
  }

  async stop(): Promise<void> {
    await this.runtime?.shutdown();
    await this.store?.close();
  }

  /** Runs the schedule's next tick through DBOS and waits for it, which only enqueues. The reads it enqueued run on their own. */
  async tick(): Promise<void> {
    this.lastTickAt = new Date(
      this.lastTickAt.getTime() + tenMinutesMilliseconds,
    );
    const handles = await DBOS.backfillSchedule(
      mentionSyncScheduleName,
      new Date(this.lastTickAt.getTime() - 1000),
      new Date(this.lastTickAt.getTime() + 1000),
    );
    await Promise.all(handles.map((handle) => handle.getResult()));
  }

  /** Waits for every connection read enqueued so far to finish, and answers how many there were. */
  async settle(): Promise<number> {
    const reads = await DBOS.listWorkflows({
      workflowName: 'mentionConnection',
    });
    await Promise.all(
      reads.map(({ workflowID }) =>
        DBOS.retrieveWorkflow(workflowID).getResult(),
      ),
    );
    return reads.length;
  }

  /** Starts a test with nothing due, nothing held and no read noted. */
  begin(): void {
    this.sync.read.length = 0;
    this.sync.due = [];
    this.sync.outcome = { status: 'synced' };
    this.sync.release();
  }
}
