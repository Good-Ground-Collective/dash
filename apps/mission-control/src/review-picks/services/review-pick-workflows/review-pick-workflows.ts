import { DBOS } from '@dbos-inc/dbos-sdk';
import { z } from 'zod';

import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { WorkflowModule } from '#src/platform/contracts/workflow-module.ts';
import {
  type ReviewPicksOutcome,
  reviewPicksReadyEventSchema,
  reviewPicksReadyEventType,
} from '#src/review-picks/contracts/review-picks-live-events.ts';
import { ReviewPickWorkflowsNotRegisteredError } from '#src/review-picks/errors.ts';
import type { ReviewPicking } from '#src/review-picks/services/review-picking/review-picking.ts';

const queueName = 'review-picks';
const requesterTopic = 'review-picks-requester';

/** Settling repeats safely, because spend is recorded once for each pull request, head and moment, and the set is stored only over an older run. */
const settleStepRetries = {
  retriesAllowed: true,
  maxAttempts: 3,
  intervalSeconds: 1,
  backoffRate: 2,
};

const reviewPickWorkflowsPropsSchema = z.object({
  picking: z
    .custom<ReviewPicking>()
    .nullable()
    .describe(
      'Null while there is no OpenAI key; a run then ends as not configured and stores nothing.',
    ),
  liveEvents: z.custom<LiveEvents>(),
});

/** A run queued before runs carried a workspace has none. */
type RunWorkflow = (
  userId: string,
  nodeId: string,
  workspaceId?: string,
) => Promise<void>;

/** Starts runs of picking the lines of pull requests. */
export interface ReviewPickWorkflows {
  /** Starts the first run for each pull request, once for each person and pull request however often it is asked. The diff is read through the connections of `workspaceId`. */
  first(props: {
    userId: string;
    workspaceId: string;
    nodeIds: readonly string[];
  }): Promise<void>;
  /** Starts a new run for the pull request at `headSha`, unless one of the same workspace for that head is already waiting in the queue, and then the person is told when that run ends too. Runs are shared only within a workspace, because a run reads the diff through its workspace's connections and tells every requester its outcome, including failure, which need not hold for another workspace. */
  rerun(props: {
    userId: string;
    workspaceId: string;
    nodeId: string;
    headSha: string;
  }): Promise<void>;
}

/**
 * Durable runs of picking the lines of a pull request, one at a time on a queue so two runs
 * can never spend the same remaining budget, in the order they were asked. A run judges in one
 * step that is never retried, so a replay never calls the model twice, then settles in the
 * next, both with the moment the run began. It ends by telling the person how it went, as
 * something of the run's workspace, so someone who has left it isn't told. A run
 * that names no workspace can't tell which connections may read the pull request, so it fails
 * without judging or storing anything.
 */
export class DbosReviewPickWorkflows
  implements ReviewPickWorkflows, WorkflowModule
{
  private readonly picking: ReviewPicking | null;
  private readonly liveEvents: LiveEvents;
  private run: RunWorkflow | null = null;

  constructor(props: z.input<typeof reviewPickWorkflowsPropsSchema>) {
    const parsed = reviewPickWorkflowsPropsSchema.parse(props);
    this.picking = parsed.picking;
    this.liveEvents = parsed.liveEvents;
  }

  async activate(): Promise<void> {
    if (this.run === null) {
      throw new ReviewPickWorkflowsNotRegisteredError();
    }
    await DBOS.registerQueue(queueName, {
      workerConcurrency: 1,
      globalConcurrency: 1,
    });
  }

  registerWorkflows(): void {
    this.run = DBOS.registerWorkflow(
      async (userId: string, nodeId: string, workspaceId?: string) => {
        const now = new Date(await DBOS.now());
        let outcome: ReviewPicksOutcome = 'failed';
        try {
          outcome = await this.pick({ userId, nodeId, workspaceId, now });
        } finally {
          const requesters = await this.requesters(userId);
          for (const requester of requesters) {
            this.liveEvents.publish({
              type: reviewPicksReadyEventType,
              audience: { kind: 'person', userId: requester, workspaceId },
              data: reviewPicksReadyEventSchema.parse({
                pullRequestNodeId: nodeId,
                outcome,
              }),
            });
          }
        }
      },
      { name: 'reviewPicksRun' },
    );
  }

  async first(props: {
    userId: string;
    workspaceId: string;
    nodeIds: readonly string[];
  }): Promise<void> {
    const run = this.registeredRun();
    for (const nodeId of props.nodeIds) {
      await DBOS.startWorkflow(run, {
        workflowID: `review-picks-first-${props.userId}-${nodeId}`,
        queueName,
        timeoutMS: null,
      })(props.userId, nodeId, props.workspaceId);
    }
  }

  async rerun(props: {
    userId: string;
    workspaceId: string;
    nodeId: string;
    headSha: string;
  }): Promise<void> {
    const run = this.registeredRun();
    const handle = await DBOS.startWorkflow(run, {
      workflowID: `review-picks-${props.nodeId}-${await DBOS.now()}`,
      queueName,
      enqueueOptions: {
        deduplicationID: `review-picks-${props.workspaceId}-${props.nodeId}-${props.headSha}`,
      },
      duplicationPolicy: 'return-existing',
    })(props.userId, props.nodeId, props.workspaceId);
    await DBOS.send(handle.workflowID, props.userId, requesterTopic);
  }

  /**
   * The person the run was started for, then everyone else who asked for the same pull request
   * and head while it waited. Their asks are DBOS messages to the run, so they survive a restart,
   * and a person who asks after the run has taken its last message still sees the shared set on
   * their next read.
   */
  private async requesters(first: string): Promise<Set<string>> {
    const everyone = new Set([first]);
    for (;;) {
      const next = await DBOS.recv<string>(requesterTopic, 0);
      if (next === null) {
        return everyone;
      }
      everyone.add(next);
    }
  }

  private async pick(props: {
    userId: string;
    nodeId: string;
    workspaceId: string | undefined;
    now: Date;
  }): Promise<ReviewPicksOutcome> {
    const { picking } = this;
    if (picking === null) {
      return 'not_configured';
    }
    const { userId, nodeId, workspaceId, now } = props;
    if (workspaceId === undefined) {
      return 'failed';
    }

    const judgment = await DBOS.runStep(
      () => picking.judge({ userId, workspaceId, nodeId, now }),
      { name: 'reviewPicksJudge', retriesAllowed: false },
    );
    await DBOS.runStep(
      () => picking.settle({ userId, nodeId, judgment, now }),
      {
        ...settleStepRetries,
        name: 'reviewPicksSettle',
      },
    );
    return judgment.status;
  }

  private registeredRun(): RunWorkflow {
    if (this.run === null) {
      throw new ReviewPickWorkflowsNotRegisteredError();
    }
    return this.run;
  }
}
