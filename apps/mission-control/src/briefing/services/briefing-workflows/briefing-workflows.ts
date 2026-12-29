import { DBOS } from '@dbos-inc/dbos-sdk';
import { z } from 'zod';

import { briefingRunInputSchema } from '#src/briefing/contracts/briefing-run-input.ts';
import type { BriefingSnapshotDigest } from '#src/briefing/contracts/briefing-snapshot.ts';
import {
  type BriefingRun,
  type BriefingRunning,
} from '#src/briefing/contracts/briefings.ts';
import {
  BriefingNotConfiguredError,
  BriefingNotRegisteredError,
  BriefingRunOutsideWorkflowError,
} from '#src/briefing/errors.ts';
import type { BriefingOwner } from '#src/briefing/contracts/briefing-owner.ts';
import type { BriefingRepository } from '#src/briefing/repositories/briefings/briefing-repository.ts';
import type { PersonTimeZoneReader } from '#src/briefing/repositories/people-time-zones/person-time-zone-reader.ts';
import {
  type BriefingAnnouncement,
  LiveBriefingAnnouncement,
} from '#src/briefing/services/briefing-announcement/briefing-announcement.ts';
import {
  type BriefingBudget,
  WorkspaceBriefingBudget,
} from '#src/briefing/services/briefing-budget/briefing-budget.ts';
import {
  BriefingRunRecords,
  type UnfinishedBriefingRun,
} from '#src/briefing/services/briefing-run-records/briefing-run-records.ts';
import {
  type BriefingDueRuns,
  ScheduledBriefingDueRuns,
} from '#src/briefing/services/briefing-due-runs/briefing-due-runs.ts';
import { BriefingWriteAttempt } from '#src/briefing/services/briefing-write-attempt/briefing-write-attempt.ts';
import type { BriefingSnapshot } from '#src/briefing/services/briefing-snapshot/briefing-snapshot.ts';
import type { BriefingWriter } from '#src/briefing/services/briefing-writer/briefing-writer.ts';
import type { WorkspaceTimeZoneReader } from '#src/spend/services/workspace-time-zones/workspace-time-zone-reader.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { WorkflowModule } from '#src/platform/contracts/workflow-module.ts';
import { PricedBriefingRunBudget } from '#src/briefing/services/briefing-run-budget/briefing-run-budget.ts';
import type { BriefingSettings } from '#src/platform/definitions/config/app-config.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import type { WorkspaceSettings } from '#src/workspaces/services/workspace-settings/workspace-settings.ts';

const queueName = 'briefing';
const scheduleName = 'briefing-hourly';
const generateWorkflowName = 'briefingGenerate';

const writeStepOptions = {
  name: 'briefingWrite',
  maxAttempts: 2,
  intervalSeconds: 2,
  backoffRate: 2,
};

const briefingGenerationPropsSchema = z.object({
  settings: z.custom<Pick<BriefingSettings, 'models'>>(),
  writer: z.custom<BriefingWriter>(),
});

const briefingWorkflowsPropsSchema = z.object({
  briefings: z.custom<BriefingRepository>(),
  workspaceSettings: z.custom<Pick<WorkspaceSettings, 'effective'>>(),
  workspaceTimeZones: z.custom<WorkspaceTimeZoneReader>(),
  people: z.custom<PersonTimeZoneReader>(),
  snapshot: z.custom<BriefingSnapshot>(),
  workspaces:
    z.custom<Pick<WorkspaceRepository, 'listForPerson' | 'membership'>>(),
  liveEvents: z.custom<LiveEvents>(),
  generation: briefingGenerationPropsSchema.nullable(),
});

type Generation = z.output<typeof briefingGenerationPropsSchema>;
type Trigger = BriefingRun['trigger'];
type GenerateWorkflow = (
  userId: string,
  workspaceId: string,
  trigger: Trigger,
) => Promise<void>;
type ScheduledWorkflow = (firedAt: Date) => Promise<void>;

export interface BriefingWorkflows extends WorkflowModule {
  /** Queues a run for the person in the workspace, or returns the run already queued or running for them there. */
  regenerate(
    props: BriefingOwner & { trigger: Trigger },
  ): Promise<{ runId: string }>;
  /** The person's newest run in the workspace that is queued or in progress. */
  running(props: BriefingOwner): Promise<BriefingRunning | null>;
}

/**
 * Durable briefing runs, one per person in each workspace they belong to. One queue takes a run
 * at a time, whoever it is for, and a person with a run queued or in progress in a workspace is
 * never given a second one there: a scheduled tick or a press of Regenerate joins the run that is
 * already there. The hourly schedule queues a run for a person in a workspace when their own
 * clock reads one of that workspace's briefing hours; see `BriefingSchedule` for why zones on a
 * 30- or 45-minute offset are briefed at :30 or :45. It queues people oldest first, and each
 * person's workspaces oldest first. Each workspace has its own budget, so when one runs out
 * partway, its runs queued later are the ones skipped and other workspaces' runs go on. A run's
 * workspace is fixed when it is queued, and a run whose person is no longer a member of it when the
 * run starts ends without a briefing. So does a queued run whose input is malformed or names no
 * workspace, which is logged. Without a configured writer nothing is scheduled, and activation
 * deletes a leftover schedule and cancels any run still waiting on the queue, since such a run
 * could only fail. A run that is dequeued before activation cancels it ends without a briefing,
 * rather than failing.
 */
export class DbosBriefingWorkflows implements BriefingWorkflows {
  private readonly briefings: BriefingRepository;
  private readonly budget: BriefingBudget;
  private readonly due: BriefingDueRuns;
  private readonly snapshot: BriefingSnapshot;
  private readonly workspaces: Pick<WorkspaceRepository, 'membership'>;
  private readonly announcement: BriefingAnnouncement;
  private readonly generation: Generation | null;
  private registered: {
    generate: GenerateWorkflow;
    scheduled: ScheduledWorkflow;
  } | null = null;

  constructor(props: z.input<typeof briefingWorkflowsPropsSchema>) {
    const parsed = briefingWorkflowsPropsSchema.parse(props);
    this.briefings = parsed.briefings;
    this.budget = new WorkspaceBriefingBudget(parsed);
    this.due = new ScheduledBriefingDueRuns(parsed);
    this.snapshot = parsed.snapshot;
    this.workspaces = parsed.workspaces;
    this.announcement = new LiveBriefingAnnouncement({
      liveEvents: parsed.liveEvents,
    });
    this.generation = parsed.generation;
  }

  async activate(): Promise<void> {
    if (this.registered === null) {
      throw new BriefingNotRegisteredError();
    }
    await DBOS.registerQueue(queueName, {
      workerConcurrency: 1,
      globalConcurrency: 1,
    });

    if (this.generation !== null) {
      await DBOS.applySchedules([
        {
          scheduleName,
          workflowFn: this.registered.scheduled,
          schedule: '0 0 * * * *',
        },
      ]);
    } else {
      if ((await DBOS.getSchedule(scheduleName)) !== null) {
        await DBOS.deleteSchedule(scheduleName);
      }
      await this.cancelWaitingRuns();
    }
  }

  async regenerate(
    props: BriefingOwner & { trigger: Trigger },
  ): Promise<{ runId: string }> {
    if (this.generation === null) {
      throw new BriefingNotConfiguredError();
    }
    if (this.registered === null) {
      throw new BriefingNotRegisteredError();
    }
    const handle = await DBOS.startWorkflow(this.registered.generate, {
      queueName,
      enqueueOptions: {
        deduplicationID: `briefing-${props.workspaceId}-${props.userId}`,
      },
      duplicationPolicy: 'return-existing',
    })(props.userId, props.workspaceId, props.trigger);
    return { runId: handle.workflowID };
  }

  async running(props: BriefingOwner): Promise<BriefingRunning | null> {
    const unfinished = await DBOS.listWorkflows({
      workflowName: generateWorkflowName,
      status: ['ENQUEUED', 'PENDING'],
      loadInput: true,
      sortDesc: true,
    });
    const own = unfinished.find((run) => {
      const input = briefingRunInputSchema.safeParse(run.input).data;
      return (
        input?.userId === props.userId &&
        input.workspaceId === props.workspaceId
      );
    });
    return own === undefined
      ? null
      : {
          runId: own.workflowID,
          startedAt: new Date(own.createdAt).toISOString(),
        };
  }

  registerWorkflows(): void {
    this.registered = {
      generate: DBOS.registerWorkflow(
        async (...input: unknown[]) => this.generateFor(input),
        { name: generateWorkflowName },
      ),
      scheduled: DBOS.registerWorkflow(
        async (firedAt: Date) => this.enqueueDue({ firedAt }),
        { name: 'briefingScheduled' },
      ),
    };
  }

  private async cancelWaitingRuns(): Promise<void> {
    const waiting = await DBOS.listQueuedWorkflows({
      queueName,
      status: ['ENQUEUED', 'DELAYED', 'PENDING'],
      loadInput: false,
      loadOutput: false,
    });
    for (const run of waiting) {
      await DBOS.cancelWorkflow(run.workflowID);
    }
  }

  private async enqueueDue(props: { firedAt: Date }): Promise<void> {
    for (const owner of await this.due.at(props.firedAt)) {
      await this.regenerate({ ...owner, trigger: 'scheduled' });
    }
  }

  private async generateFor(input: unknown[]): Promise<void> {
    const generation = this.generation;
    if (generation === null) {
      return;
    }
    const runId = DBOS.workflowID;
    if (runId === undefined) {
      throw new BriefingRunOutsideWorkflowError();
    }
    const { data: run, error } = briefingRunInputSchema.safeParse(input);
    if (run === undefined) {
      DBOS.logger.warn(
        `Briefing run ${runId} ended without a briefing, its input is malformed: ${z.prettifyError(error)}`,
      );
      return;
    }
    if (!(await this.isStillMember(run))) {
      return;
    }
    const startedAt = new Date(await DBOS.now());

    const runBudget = await new PricedBriefingRunBudget({
      budget: this.budget,
      models: generation.settings.models,
    }).asStep({ workspaceId: run.workspaceId, now: startedAt });
    this.announcement.progress(run, { runId, stage: 'snapshot' });
    const snapshot = await this.takeSnapshot({ ...run, now: startedAt });

    const affordable = PricedBriefingRunBudget.affords({
      ...runBudget,
      writer: generation.writer,
      snapshot,
      attempts: writeStepOptions.maxAttempts,
    });
    if (!affordable) {
      await this.save({
        runId,
        run: BriefingRunRecords.skippedOverBudget({ ...run, startedAt }),
      });
      return;
    }

    this.announcement.progress(run, { runId, stage: 'writing' });
    const outcome = await BriefingWriteAttempt.runAsStep({
      writer: generation.writer,
      snapshot,
      model: runBudget.model,
      step: writeStepOptions,
    });
    this.announcement.progress(run, { runId, stage: 'saving' });
    await this.save({
      runId,
      run: BriefingRunRecords.written({
        ...run,
        startedAt,
        snapshot,
        outcome,
        prices: runBudget.model.prices,
      }),
    });
  }

  private async isStillMember(owner: BriefingOwner): Promise<boolean> {
    return DBOS.runStep(
      async () => (await this.workspaces.membership(owner)) !== null,
      { name: 'briefingMember' },
    );
  }

  /** Takes the full snapshot of the workspace for the person, counting what changed from when their previous successful briefing there read its data. */
  private async takeSnapshot(
    props: BriefingOwner & { now: Date },
  ): Promise<BriefingSnapshotDigest> {
    const readAt = await DBOS.runStep(
      async () => {
        const previous = await this.briefings.latestSucceeded(props);
        return previous?.snapshotAt ?? previous?.startedAt ?? null;
      },
      { name: 'briefingPrevious' },
    );
    const previousBriefingAt = readAt === null ? null : new Date(readAt);

    return DBOS.runStep(
      () => this.snapshot.of({ ...props, previousBriefingAt }),
      { name: 'briefingSnapshot' },
    );
  }

  private async save(props: {
    runId: string;
    run: UnfinishedBriefingRun;
  }): Promise<void> {
    const finishedAt = new Date(await DBOS.now());
    const recorded = await DBOS.runStep(
      () => this.briefings.record({ ...props.run, finishedAt }),
      { name: 'briefingRecord' },
    );
    this.announcement.ready(props.run, {
      runId: props.runId,
      briefingId: recorded.id,
      status: recorded.status,
    });
  }
}
