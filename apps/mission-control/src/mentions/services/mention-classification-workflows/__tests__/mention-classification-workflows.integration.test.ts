import { DBOS } from '@dbos-inc/dbos-sdk';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

import { ClassificationRig } from '#src/mentions/__tests__/support/classification/classification-rig.ts';
import { SyntheticMentions } from '#src/mentions/__tests__/support/synthetic-mentions.ts';
import {
  MentionClassificationWorkflows,
  mentionClassificationScheduleName,
} from '#src/mentions/services/mention-classification-workflows/mention-classification-workflows.ts';
import { DbosWorkflowRuntime } from '#src/platform/services/workflows/workflow-runtime.ts';

const databaseUrl = inject('databaseUrl');
const databaseName = 'dash_test_mention_classification_workflows';
const fiveMinutesMilliseconds = 5 * 60 * 1000;

let runtime: DbosWorkflowRuntime | undefined;
/** The ticks run an hour ahead of the clock the workflow judges by, so a failed call's wait is over by the next tick. */
let lastTickAt = new Date(
  Math.ceil((Date.now() + 60 * 60 * 1000) / fiveMinutesMilliseconds) *
    fiveMinutesMilliseconds,
);

class Ticks {
  /** Runs the schedule's next tick through DBOS and waits for every judgment it enqueued. */
  static async run(): Promise<void> {
    lastTickAt = new Date(lastTickAt.getTime() + fiveMinutesMilliseconds);
    const handles = await DBOS.backfillSchedule(
      mentionClassificationScheduleName,
      new Date(lastTickAt.getTime() - 1000),
      new Date(lastTickAt.getTime() + 1000),
    );
    await Promise.all(handles.map((handle) => handle.getResult()));
    const judgments = await DBOS.listWorkflows({
      workflowName: 'mentionClassify',
    });
    await Promise.all(
      judgments.map(({ workflowID }) =>
        DBOS.retrieveWorkflow(workflowID).getResult(),
      ),
    );
  }
}

const rig = new ClassificationRig();

beforeAll(async () => {
  if (databaseUrl === null) {
    return;
  }
  const server = new pg.Client({ connectionString: databaseUrl });
  await server.connect();
  try {
    await server.query(
      `drop database if exists "${databaseName}" with (force)`,
    );
    await server.query(`create database "${databaseName}"`);
  } finally {
    await server.end();
  }

  const workflows = new MentionClassificationWorkflows({
    classification: rig.classification,
  });
  workflows.registerWorkflows();
  const url = new URL(databaseUrl);
  url.pathname = `/${databaseName}`;
  runtime = new DbosWorkflowRuntime({
    databaseUrl: url.toString(),
    logLevel: 'error',
  });
  await runtime.launch();
  await workflows.activate();
  await DBOS.pauseSchedule(mentionClassificationScheduleName);
});

afterAll(async () => {
  await runtime?.shutdown();
});

describe.skipIf(databaseUrl === null)('Mention judging on DBOS', () => {
  it('judges each collected mention once and raises the ones that ask something', async () => {
    rig.classifier
      .answer({ actionable: 0.9, urgency: 5 })
      .answer({ actionable: 0.1, urgency: 1 });
    await rig.collect();
    await rig.collect(
      SyntheticMentions.github({
        externalId: 'IC_thanks',
        text: '@ada-example thanks!',
      }),
    );

    await Ticks.run();
    await Ticks.run();

    expect(rig.classifier.inputs).toHaveLength(2);
    expect(rig.attention.open.map(({ urgency }) => urgency)).toEqual([5]);
    expect(rig.spend).toHaveLength(2);
  }, 30_000);

  it('shows a mention whose call fails and judges it on a later tick', async () => {
    rig.classifier.fail('provider').answer({ actionable: 0.8, urgency: 3 });
    const mention = await rig.collect(
      SyntheticMentions.github({
        externalId: 'IC_retry',
        text: '@ada-example can you approve?',
      }),
    );
    const before = rig.attention.open.length;

    await Ticks.run();
    const afterFailure = rig.attention.open.length;
    expect(rig.verdicts.kept.get(mention.id)).toMatchObject({
      fallbackReason: 'failed',
    });

    await Ticks.run();

    expect(afterFailure).toBe(before + 1);
    expect(rig.verdicts.kept.get(mention.id)).toMatchObject({
      outcome: 'classified',
    });
  }, 30_000);

  it('finishes a run queued with only a mention id without judging it', async () => {
    const mention = await rig.collect(
      SyntheticMentions.github({ externalId: 'IC_legacy' }),
    );
    const asked = rig.classifier.inputs.length;
    const spent = rig.spend.length;

    const handle = await DBOS.enqueueWorkflowWithOptions(
      { workflowName: 'mentionClassify', queueName: 'mention-classification' },
      mention.id,
    );
    await handle.getResult();

    expect(await DBOS.listWorkflowSteps(handle.workflowID)).toEqual([]);
    expect(rig.classifier.inputs).toHaveLength(asked);
    expect(rig.spend).toHaveLength(spent);
    expect(rig.verdicts.kept.has(mention.id)).toBe(false);
  }, 30_000);
});
