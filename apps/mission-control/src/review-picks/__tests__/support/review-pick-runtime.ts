import { DBOS } from '@dbos-inc/dbos-sdk';
import pg from 'pg';

import type { LiveEvent } from '#src/live/contracts/live-event.ts';
import type { WorkflowModule } from '#src/platform/contracts/workflow-module.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import { DbosWorkflowRuntime } from '#src/platform/services/workflows/workflow-runtime.ts';
import { reviewPicksReadyEventType } from '#src/review-picks/contracts/review-picks-live-events.ts';

/** A DBOS runtime on a database of its own, launched with the review pick workflows registered. */
export class ReviewPickRuntime {
  static async launch(props: {
    serverUrl: string;
    name: string;
    workflows: WorkflowModule;
  }): Promise<DbosWorkflowRuntime> {
    const server = new pg.Client({ connectionString: props.serverUrl });
    await server.connect();
    try {
      await server.query(
        `drop database if exists "${props.name}" with (force)`,
      );
      await server.query(`create database "${props.name}"`);
    } finally {
      await server.end();
    }

    props.workflows.registerWorkflows();
    const url = new URL(props.serverUrl);
    url.pathname = `/${props.name}`;
    const runtime = new DbosWorkflowRuntime({
      databaseUrl: url.toString(),
      logLevel: 'error',
    });
    await runtime.launch();
    await props.workflows.activate();
    return runtime;
  }

  /** Waits for every run of the pull request to end, however it ended. */
  static async settled(nodeId: string): Promise<void> {
    const runs = await DBOS.listWorkflows({ workflowName: 'reviewPicksRun' });
    await Promise.all(
      runs
        .filter(({ workflowID }) => workflowID.includes(nodeId))
        .map(({ workflowID }) =>
          DBOS.retrieveWorkflow(workflowID)
            .getResult()
            .catch(() => undefined),
        ),
    );
  }

  static async runsOf(nodeId: string) {
    const runs = await DBOS.listWorkflows({ workflowName: 'reviewPicksRun' });
    return runs.filter(({ workflowID }) => workflowID.includes(nodeId));
  }

  /** The ready events published to the live stream, as they arrive. */
  static readyEvents(liveEvents: LiveEvents): LiveEvent[] {
    const heard: LiveEvent[] = [];
    liveEvents.subscribe((event) => {
      if (event.type === reviewPicksReadyEventType) {
        heard.push(event);
      }
    });
    return heard;
  }
}
