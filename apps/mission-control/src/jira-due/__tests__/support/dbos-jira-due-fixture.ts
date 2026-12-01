import { DBOS } from '@dbos-inc/dbos-sdk';
import pg from 'pg';
import { z } from 'zod';

import { NeedsYouJiraDueAttention } from '#src/agents/services/needs-you-jira-due-attention/needs-you-jira-due-attention.ts';
import {
  JiraDueDatabase,
  jiraPeople,
  jiraSites,
} from '#src/jira-due/__tests__/support/jira-due-database.ts';
import { ScriptedDueWorkReader } from '#src/jira-due/__tests__/support/scripted-due-work-reader.ts';
import { TrackedJiraDueSync } from '#src/jira-due/services/jira-due-sync/jira-due-sync.ts';
import {
  JiraDueWorkflows,
  jiraDueSyncScheduleName,
} from '#src/jira-due/services/jira-due-workflows/jira-due-workflows.ts';
import type { LiveEvent } from '#src/live/contracts/live-event.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import { DbosWorkflowRuntime } from '#src/platform/services/workflows/workflow-runtime.ts';

const dbosJiraDueFixturePropsSchema = z.object({
  databaseUrl: z.url(),
  name: z.string().min(1),
});

const quarterHourMilliseconds = 15 * 60 * 1000;

/**
 * The Jira due-issue sync on the real DBOS runtime over a disposable migrated database, with
 * Ada's one Jira site, a scripted Jira, and the real Needs you repository. Ticks of its
 * schedule are backfilled at times the test chooses, so the schedule's own clock never fires.
 */
export class DbosJiraDueFixture {
  readonly reader = new ScriptedDueWorkReader();
  readonly published: LiveEvent[] = [];
  private readonly props: z.output<typeof dbosJiraDueFixturePropsSchema>;
  private readonly liveEvents = new InProcessLiveEvents();
  private store: JiraDueDatabase | undefined;
  private runtime: DbosWorkflowRuntime | undefined;
  private lastTickAt = new Date('2026-11-30T10:00:00Z');

  constructor(props: z.input<typeof dbosJiraDueFixturePropsSchema>) {
    this.props = dbosJiraDueFixturePropsSchema.parse(props);
    this.liveEvents.subscribe((event) => this.published.push(event));
  }

  get records(): JiraDueDatabase {
    return JiraDueDatabase.required(this.store);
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

    this.store = await JiraDueDatabase.open({
      serverUrl: this.props.databaseUrl,
      name: this.props.name,
    });
    const workflows = new JiraDueWorkflows({
      sync: new TrackedJiraDueSync({
        reader: this.reader,
        vault: {
          open: async () => ({
            site: 'example.atlassian.net',
            email: 'ada@example.com',
            token: 'synthetic-token',
          }),
        },
        targets: this.store.targets,
        pauses: this.store.pauses,
        attention: new NeedsYouJiraDueAttention({
          items: this.store.needsYou,
          liveEvents: this.liveEvents,
        }),
      }),
    });
    workflows.registerWorkflows();

    const url = new URL(this.props.databaseUrl);
    url.pathname = `/${this.props.name}`;
    this.runtime = new DbosWorkflowRuntime({
      databaseUrl: url.toString(),
      logLevel: 'error',
    });
    await this.runtime.launch();
    await workflows.activate();
    await DBOS.pauseSchedule(jiraDueSyncScheduleName);
  }

  async stop(): Promise<void> {
    await this.runtime?.shutdown();
    await this.store?.close();
  }

  /** Starts a test with Ada's Jira site and no items, no pause and nothing read yet. */
  async begin(): Promise<void> {
    this.published.length = 0;
    this.reader.reads.length = 0;
    this.reader.failure = null;
    await this.records.reset();
    await this.records.addSite({
      id: jiraSites.adaExample,
      connectedBy: jiraPeople.ada,
    });
  }

  /** Runs the schedule's next tick through DBOS and waits for it and for every connection read it enqueued, so what a test asserts afterwards is settled. */
  async tick(): Promise<void> {
    this.lastTickAt = new Date(
      this.lastTickAt.getTime() + quarterHourMilliseconds,
    );
    const handles = await DBOS.backfillSchedule(
      jiraDueSyncScheduleName,
      new Date(this.lastTickAt.getTime() - 1000),
      new Date(this.lastTickAt.getTime() + 1000),
    );
    await Promise.all(handles.map((handle) => handle.getResult()));

    const reads = await DBOS.listWorkflows({
      workflowName: 'jiraDueConnection',
    });
    await Promise.all(
      reads.map(({ workflowID }) =>
        DBOS.retrieveWorkflow(workflowID).getResult(),
      ),
    );
  }
}
