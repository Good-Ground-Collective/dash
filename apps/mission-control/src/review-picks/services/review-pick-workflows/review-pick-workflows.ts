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
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';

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
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
});

/** A run queued before runs carried a workspace has none. */
type RunWorkflow = (
  userId: string,
  nodeId: string,
  workspaceId?: string,
) => Promise<void>;

/** Starts runs of picking the lines of pull requests. */
export interface ReviewPickWorkflows {
  /** Starts the first run for each pull request, once for each person, pull request and workspace however often it is asked. The diff is read through the connections of `workspaceId`. */
  first(props: {
    userId: string;
    workspaceId: string;
    nodeIds: readonly string[];
  }): Promise<void>;
  /** Starts a new run for the pull request at `headSha`, unless one of the same workspace for that head is already waiting in the queue, and then the person is told when that run ends too, if they are still in the workspace. Runs are shared only within a workspace, because a run reads the diff through its workspace's connections and tells every requester still in the workspace its outcome, including failure, which need not hold for another workspace. */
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
 * next, both with the moment the run began. A run is judged and metered as the person it was
 * started for while they are in its workspace, and otherwise as the first who asked after them
 * and still is, so one person leaving doesn't fail the run for the others. It ends by telling
 * everyone who asked and is still in the workspace how it went. A run that names no workspace
 * can't tell which connections may read the pull request, so it fails without judging or
 * storing anything.
 */
export class DbosReviewPickWorkflows
  implements ReviewPickWorkflows, WorkflowModule
{
  private readonly picking: ReviewPicking | null;
  private readonly liveEvents: LiveEvents;
  private readonly workspaces: Pick<WorkspaceRepository, 'membership'>;
  private run: RunWorkflow | null = null;

  constructor(props: z.input<typeof reviewPickWorkflowsPropsSchema>) {
    const parsed = reviewPickWorkflowsPropsSchema.parse(props);
    this.picking = parsed.picking;
    this.liveEvents = parsed.liveEvents;
    this.workspaces = parsed.workspaces;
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
        const requesters = new Set([userId]);
        let outcome: ReviewPicksOutcome = 'failed';
        try {
          await this.collectRequesters(requesters);
          const [judgedFor = userId] = await DBOS.runStep(
            () => this.stillMembers(requesters, workspaceId),
            { name: 'reviewPicksRequester' },
          );
          outcome = await this.pick({
            userId: judgedFor,
            nodeId,
            workspaceId,
            now,
          });
        } finally {
          await this.collectRequesters(requesters);
          const told = await DBOS.runStep(
            () => this.stillMembers(requesters, workspaceId),
            { name: 'reviewPicksRecipients' },
          );
          for (const requester of told) {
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
        workflowID: `review-picks-first-${props.workspaceId}-${props.userId}-${nodeId}`,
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
      workflowID: `review-picks-${props.workspaceId}-${props.nodeId}-${await DBOS.now()}`,
      queueName,
      enqueueOptions: {
        deduplicationID: `review-picks-${props.workspaceId}-${props.nodeId}-${props.headSha}`,
      },
      duplicationPolicy: 'return-existing',
    })(props.userId, props.nodeId, props.workspaceId);
    await DBOS.send(handle.workflowID, props.userId, requesterTopic);
  }

  /**
   * Adds everyone else who has asked for the same pull request and head since the run was last
   * asked, keeping the order they asked in. Their asks are DBOS messages to the run, so they
   * survive a restart, and a person who asks after the run has taken its last message still sees
   * the workspace's set on their next read.
   */
  private async collectRequesters(requesters: Set<string>): Promise<void> {
    for (;;) {
      const next = await DBOS.recv<string>(requesterTopic, 0);
      if (next === null) {
        return;
      }
      requesters.add(next);
    }
  }

  /** The requesters who are in the workspace, in the order they asked. A run that names no workspace keeps them all. */
  private async stillMembers(
    requesters: ReadonlySet<string>,
    workspaceId: string | undefined,
  ): Promise<string[]> {
    if (workspaceId === undefined) {
      return [...requesters];
    }
    const members: string[] = [];
    for (const userId of requesters) {
      const membership = await this.workspaces.membership({
        userId,
        workspaceId,
      });
      if (membership !== null) {
        members.push(userId);
      }
    }
    return members;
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
      () => picking.settle({ userId, workspaceId, nodeId, judgment, now }),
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
