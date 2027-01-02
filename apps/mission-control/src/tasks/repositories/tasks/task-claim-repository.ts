import { and, eq, inArray, type SQL, sql } from 'drizzle-orm';
import { z } from 'zod';

import type { ClaudeTokenSelection } from '#src/agent-profiles/services/claude-token-selection/claude-token-selection.ts';
import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import type {
  Database,
  Transaction,
} from '#src/platform/services/database/database.ts';
import type {
  TaskClaimProps,
  TaskClaimResult,
  TaskFinishProps,
  TaskFinishResult,
  TaskLeaseResult,
  TaskUpdateProps,
} from '#src/tasks/contracts/task-operations.ts';
import { RevokedRunEndings } from '#src/tasks/definitions/revoked-run-endings/revoked-run-endings.ts';
import { taskLimits } from '#src/tasks/definitions/task-limits/task-limits.ts';
import { heldTaskStates } from '#src/tasks/definitions/task-states/task-states.ts';
import {
  type BenchSlotRepository,
  DrizzleBenchSlotRepository,
} from '#src/tasks/slots/repositories/bench-slots/bench-slot-repository.ts';
import {
  DrizzleTaskRunEndingRepository,
  type TaskRunEndingRepository,
} from '#src/tasks/repositories/run-endings/task-run-ending-repository.ts';
import { MissionPauses } from '#src/tasks/repositories/tasks/mission-pauses.ts';
import { PausedMissionExclusion } from '#src/tasks/repositories/tasks/paused-mission-exclusion.ts';
import { UnrunnableTaskExclusions } from '#src/tasks/repositories/tasks/unrunnable-task-exclusions.ts';
import { TaskRows } from '#src/tasks/repositories/tasks/task-rows.ts';
import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';

const drizzleTaskClaimRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
  claudeTokens: z.custom<Pick<ClaudeTokenSelection, 'choose' | 'chooseOwn'>>(),
});

/**
 * The calls a bench makes about a task it holds: taking it, keeping its lease, reporting progress and ending it. Every call after the claim is fenced by the claim id, so a bench whose claim lapsed and was replaced cannot change the task.
 */
export interface TaskClaimRepository {
  /**
   * Hands the `queued` task to its own bench under a new claim id and a lease of two minutes from
   * `now`. Refuses with `bench_full` when the task's weight on top of the held tasks' exceeds the
   * bench's slots, and with `unavailable` when the task is not queued for that bench or another
   * claim took it, or is of another workspace than the bench. A chat is also `unavailable` when
   * `chat` is `false`, as is an agent task when `agents` is `false`, a task with no agent when
   * `personal` is `false`, a mission that runs on the host when `os` is not a Mac's, and a paused
   * task with no unread owner message. A `resumable` chat holds no slot. Every claim chooses the
   * Claude token for the run again: for an agent task from those its owner lent the agent, where a
   * token pinned on the task is the one chosen while it is usable, and for a task with no agent
   * from its owner's own. With none usable the claim is refused with `no_claude_token` and the task
   * stays queued.
   */
  claim(props: TaskClaimProps): Promise<TaskClaimResult>;
  /** Extends the lease of a task held under `claimId`, unless its credentials were revoked, so a bench that goes on renewing still loses the task within one lease. Changes nothing when the claim is not the task's. */
  renew(props: {
    workspaceId: string;
    taskId: string;
    claimId: string;
    now: Date;
  }): Promise<TaskLeaseResult>;
  /**
   * Records a reported state, notes the bench made progress and renews the lease. An update whose
   * `seq` is not newer than the last one seen is ignored. A chat reported `resumable` is no longer
   * held: it keeps its session and takes no slot. A mission asked to stop or cancel ends
   * `cancelled` instead, and a pause its bench had not heard takes effect. Changes nothing when the
   * claim is not the task's.
   *
   * A task whose credentials were revoked keeps its lease as it is. Reported `resumable`, a chat
   * also gives up its claim, and ends `cancelled` when it was asked to cancel or stop.
   */
  applyUpdate(props: TaskUpdateProps): Promise<TaskLeaseResult>;
  /**
   * Ends the task as the bench reported. Ending it again under the same claim returns it as it was
   * ended. Changes nothing when the claim is not the task's or the task is not `benchId`'s.
   *
   * A task whose credentials were revoked ends as `RevokedRunEndings` says. A chat made
   * `resumable` gives up its claim, so finishing it again finds no claim: `lease_lost`.
   */
  finish(props: TaskFinishProps): Promise<TaskFinishResult>;
}

/**
 * Claims on one bench take turns by holding the bench's account row, so two claims for one task cannot both win.
 */
export class DrizzleTaskClaimRepository implements TaskClaimRepository {
  private readonly database: Database;

  private readonly claudeTokens: Pick<
    ClaudeTokenSelection,
    'choose' | 'chooseOwn'
  >;

  private readonly slots: BenchSlotRepository;

  private readonly endings: TaskRunEndingRepository =
    new DrizzleTaskRunEndingRepository();

  constructor(props: z.input<typeof drizzleTaskClaimRepositoryPropsSchema>) {
    const parsed = drizzleTaskClaimRepositoryPropsSchema.parse(props);
    this.database = parsed.database;
    this.claudeTokens = parsed.claudeTokens;
    this.slots = new DrizzleBenchSlotRepository({ database: this.database });
  }

  async claim(props: TaskClaimProps): Promise<TaskClaimResult> {
    return this.database.inWorkspace(props.workspaceId, async (transaction) => {
      const [bench] = await transaction
        .select({ id: serviceProfileTable.principalId })
        .from(serviceProfileTable)
        .where(eq(serviceProfileTable.principalId, props.benchId))
        .for('no key update');
      if (bench === undefined) {
        return { kind: 'unavailable' };
      }

      const [candidate] = await transaction
        .select({
          agentId: taskTable.agentProfileId,
          ownerUserId: taskTable.ownerUserId,
          workspaceId: taskTable.workspaceId,
          slotWeight: taskTable.slotWeight,
          claudeTokenPinId: taskTable.claudeTokenPinId,
        })
        .from(taskTable)
        .where(
          and(
            eq(taskTable.id, props.taskId),
            eq(taskTable.state, 'queued'),
            eq(taskTable.serviceProfileId, props.benchId),
            ...UnrunnableTaskExclusions.of(props),
            PausedMissionExclusion.of(),
          ),
        )
        .for('update', { skipLocked: true });
      if (candidate === undefined) {
        return { kind: 'unavailable' };
      }

      const { capacity, used } = await this.slots.usage(props, transaction);
      if (used + candidate.slotWeight > capacity) {
        return { kind: 'bench_full' };
      }

      return this.startRun(transaction, {
        ...props,
        agentId: candidate.agentId,
        ownerUserId: candidate.ownerUserId,
        workspaceId: candidate.workspaceId,
        claudeTokenPinId: candidate.claudeTokenPinId,
      });
    });
  }

  async renew(props: {
    workspaceId: string;
    taskId: string;
    claimId: string;
    now: Date;
  }): Promise<TaskLeaseResult> {
    const [row] = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .update(taskTable)
        .set({
          leaseExpiresAt: DrizzleTaskClaimRepository.unlessRevoked(props.now),
        })
        .where(DrizzleTaskClaimRepository.held(props))
        .returning(),
    );
    return row === undefined
      ? { kind: 'lease_lost' }
      : { kind: 'held', task: TaskRows.task(row) };
  }

  async applyUpdate(props: TaskUpdateProps): Promise<TaskLeaseResult> {
    return this.database.inWorkspace(props.workspaceId, async (transaction) => {
      const [current] = await transaction
        .select()
        .from(taskTable)
        .where(DrizzleTaskClaimRepository.held(props))
        .for('update');
      if (current === undefined) {
        return { kind: 'lease_lost' };
      }
      const seen = current.lastSeq;
      if (props.seq !== undefined && seen !== null && props.seq <= seen) {
        return { kind: 'held', task: TaskRows.task(current) };
      }

      const released = props.state === 'resumable';
      if (released && current.credentialsRevokedAt !== null) {
        return {
          kind: 'held',
          task: await this.endings.giveUp(transaction, current, props),
        };
      }
      const cancelledMission =
        current.missionObjectiveId !== null &&
        current.cancelRequestedAt !== null;
      const stopped =
        released && (current.stopRequestedAt !== null || cancelledMission);
      const [row] = await transaction
        .update(taskTable)
        .set({
          state: stopped ? 'cancelled' : props.state,
          endedAt: stopped ? props.now : current.endedAt,
          sessionId: props.sessionId ?? current.sessionId,
          questionId:
            props.state === 'waiting_on_you'
              ? (props.questionId ?? null)
              : null,
          resumableAt: released && !stopped ? props.now : null,
          lastSeq: props.seq ?? seen,
          lastProgressAt: props.now,
          leaseExpiresAt: DrizzleTaskClaimRepository.unlessRevoked(props.now),
          ...MissionPauses.afterReport(current, props),
        })
        .where(eq(taskTable.id, props.taskId))
        .returning();
      return { kind: 'held', task: TaskRows.task(row ?? current) };
    });
  }

  async finish(props: TaskFinishProps): Promise<TaskFinishResult> {
    return this.database.inWorkspace(props.workspaceId, async (transaction) => {
      const [current] = await transaction
        .select()
        .from(taskTable)
        .where(
          and(
            eq(taskTable.id, props.taskId),
            eq(taskTable.claimId, props.claimId),
            eq(taskTable.serviceProfileId, props.benchId),
          ),
        )
        .for('update');
      if (current === undefined) {
        return { kind: 'lease_lost' };
      }
      if (!heldTaskStates.some((state) => state === current.state)) {
        return {
          kind: 'ended',
          task: TaskRows.task(current),
          transitioned: false,
        };
      }

      const ending =
        current.credentialsRevokedAt === null
          ? 'as_reported'
          : RevokedRunEndings.ofFinish(current, props);
      const task =
        ending === 'resumable'
          ? await this.endings.release(transaction, current, props)
          : await this.endings.end(transaction, current, { ...props, ending });
      return { kind: 'ended', task, transitioned: true };
    });
  }

  /** Puts the locked task under a new claim, with a Claude token chosen for this run. */
  private async startRun(
    transaction: Transaction,
    props: {
      taskId: string;
      agentId: string | null;
      ownerUserId: string;
      workspaceId: string;
      claudeTokenPinId: string | null;
      now: Date;
    },
  ): Promise<TaskClaimResult> {
    const claudeTokenId =
      props.agentId === null
        ? await this.claudeTokens.chooseOwn({
            transaction,
            starterUserId: props.ownerUserId,
            workspaceId: props.workspaceId,
            now: props.now,
          })
        : await this.claudeTokens.choose({
            transaction,
            agentProfileId: props.agentId,
            starterUserId: props.ownerUserId,
            preferredTokenId: props.claudeTokenPinId,
            now: props.now,
          });
    if (claudeTokenId === null) {
      return { kind: 'no_claude_token' };
    }

    const [row] = await transaction
      .update(taskTable)
      .set({
        state: 'running',
        claudeTokenId,
        claimId: crypto.randomUUID(),
        claimedAt: props.now,
        startedAt: props.now,
        lastProgressAt: props.now,
        leaseExpiresAt: DrizzleTaskClaimRepository.leaseEnd(props.now),
        stopServedAt: null,
        credentialsRevokedAt: null,
        jiraAccess: null,
        failureReason: null,
        failureMessage: null,
        pauseRequestedAt: MissionPauses.toTell(),
      })
      .where(eq(taskTable.id, props.taskId))
      .returning();
    if (row === undefined) {
      return { kind: 'unavailable' };
    }
    return { kind: 'claimed', task: TaskRows.task(row) };
  }

  private static held(props: { taskId: string; claimId: string }) {
    return and(
      eq(taskTable.id, props.taskId),
      eq(taskTable.claimId, props.claimId),
      inArray(taskTable.state, heldTaskStates),
    );
  }

  /** The lease as a renewal at `now` leaves it: extended, or as it was once the credentials were revoked. */
  private static unlessRevoked(now: Date): SQL {
    const end = DrizzleTaskClaimRepository.leaseEnd(now).toISOString();
    return sql`case when ${taskTable.credentialsRevokedAt} is null then ${end}::timestamptz else ${taskTable.leaseExpiresAt} end`;
  }

  private static leaseEnd(now: Date): Date {
    return new Date(now.getTime() + taskLimits.leaseTtlMs);
  }
}
