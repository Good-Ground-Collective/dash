import { z } from 'zod';

import type {
  NewTask,
  ResearchThread,
  Task,
  TaskLinks,
} from '#src/tasks/contracts/task.ts';
import type { ChatMessage } from '#src/tasks/contracts/task-transcript.ts';
import type {
  BenchPlace,
  TaskCancelProps,
  TaskClaimProps,
  TaskClaimResult,
  TaskFinishProps,
  TaskFinishResult,
  TaskLeaseResult,
  TaskOfferOptions,
  TaskPlace,
  TaskSweepFailureProps,
  TaskUpdateProps,
  ThreadPlace,
} from '#src/tasks/contracts/task-operations.ts';
import { openTaskStates } from '#src/tasks/definitions/task-states/task-states.ts';
import { InMemoryTaskInsertions } from '#src/tasks/__tests__/support/task-insertion/in-memory-task-insertions.ts';
import { InMemoryTaskLimits } from '#src/tasks/__tests__/support/bench-settings/in-memory-task-limits.ts';
import type { TaskClaudeTokens } from '#src/tasks/__tests__/support/claude-tokens/task-claude-tokens.ts';
import { TaskLeases } from '#src/tasks/__tests__/support/task-leases.ts';
import type { BenchSlotRepository } from '#src/tasks/slots/repositories/bench-slots/bench-slot-repository.ts';
import type { TaskBenchSettingsRepository } from '#src/tasks/repositories/task-bench-settings/task-bench-settings-repository.ts';
import type {
  NewThreadTask,
  StartedThreadTask,
  TaskInsertionRepository,
} from '#src/tasks/repositories/task-insertion/task-insertion-repository.ts';
import type { TaskRepository } from '#src/tasks/repositories/tasks/task-repository.ts';

const inMemoryTasksPropsSchema = z.object({
  stored: z.custom<Map<string, Task>>((value) => value instanceof Map),
  threads: z.custom<Map<string, ResearchThread>>(
    (value) => value instanceof Map,
  ),
  benchOwners: z.custom<Map<string, string>>((value) => value instanceof Map),
  benchWorkspaceOf: z.custom<(benchId: string) => string | null>(
    (value) => value instanceof Function,
  ),
  benchSettings: z.custom<Pick<TaskBenchSettingsRepository, 'get'>>(),
  claudeTokens: z.custom<Pick<TaskClaudeTokens, 'chooseFor'>>(),
  benchSlots: z.custom<BenchSlotRepository>(),
  messages: z.custom<ChatMessage[]>((value) => Array.isArray(value)),
});

/** Tasks held in memory, with the same rules as the Postgres repository. */
export class InMemoryTasks implements TaskRepository {
  private readonly stored: Map<string, Task>;
  private readonly insertions: TaskInsertionRepository;
  private readonly benchWorkspaceOf: (benchId: string) => string | null;
  private readonly limits: InMemoryTaskLimits;
  private readonly claudeTokens: Pick<TaskClaudeTokens, 'chooseFor'>;
  private readonly benchSlots: BenchSlotRepository;
  private readonly messages: ChatMessage[];

  constructor(props: z.input<typeof inMemoryTasksPropsSchema>) {
    const parsed = inMemoryTasksPropsSchema.parse(props);
    this.stored = parsed.stored;
    this.insertions = new InMemoryTaskInsertions(parsed);
    this.benchWorkspaceOf = parsed.benchWorkspaceOf;
    this.claudeTokens = parsed.claudeTokens;
    this.benchSlots = parsed.benchSlots;
    this.messages = parsed.messages;
    this.limits = new InMemoryTaskLimits({
      stored: this.stored,
      benchSettings: parsed.benchSettings,
    });
  }

  insert(task: NewTask): Promise<Task> {
    return this.insertions.insert(task);
  }

  insertInNewThread(props: NewThreadTask): Promise<StartedThreadTask> {
    return this.insertions.insertInNewThread(props);
  }

  async find(props: {
    workspaceId: string;
    taskId: string;
  }): Promise<Task | null> {
    const found = this.stored.get(props.taskId);
    return found?.workspaceId === props.workspaceId
      ? structuredClone(found)
      : null;
  }

  async findStartedBy(props: {
    ownerUserId: string;
    taskId: string;
  }): Promise<Task | null> {
    const found = this.stored.get(props.taskId);
    return found?.ownerUserId === props.ownerUserId
      ? structuredClone(found)
      : null;
  }

  async listForThread(thread: ThreadPlace): Promise<Task[]> {
    return this.select(InMemoryTasks.of(thread), 'queuedAt');
  }

  async firstLinksForThread(thread: ThreadPlace): Promise<TaskLinks> {
    const [first] = this.select(InMemoryTasks.of(thread), 'queuedAt');
    return first === undefined ? {} : structuredClone(first.links);
  }

  async latestForThreads(props: {
    workspaceId: string;
    threadIds: string[];
  }): Promise<Map<string, Task>> {
    const latest = new Map<string, Task>();
    for (const task of this.select(
      (candidate) =>
        candidate.workspaceId === props.workspaceId &&
        props.threadIds.includes(candidate.threadId),
      'queuedAt',
    )) {
      latest.set(task.threadId, task);
    }
    return latest;
  }

  async latestDone(thread: ThreadPlace): Promise<Task | null> {
    const done = this.select(
      (task) => InMemoryTasks.of(thread)(task) && task.state === 'done',
      'endedAt',
    );
    return done.at(-1) ?? null;
  }

  async offers(
    bench: BenchPlace,
    limit: number,
    options: TaskOfferOptions = {},
  ): Promise<Task[]> {
    const { benchId, workspaceId } = bench;
    const benchWorkspaceId = this.benchWorkspaceOf(benchId);
    const claim = { benchId, benchWorkspaceId, ...options };
    return this.select(
      (task) =>
        task.workspaceId === workspaceId &&
        TaskLeases.isClaimableBy(task, claim, this.messages),
      'queuedAt',
    ).slice(0, limit);
  }

  async held(bench: BenchPlace): Promise<Task[]> {
    return this.select(
      (task) =>
        task.workspaceId === bench.workspaceId &&
        task.benchId === bench.benchId &&
        TaskLeases.isHeld(task),
      'queuedAt',
    );
  }

  async claim(props: TaskClaimProps): Promise<TaskClaimResult> {
    const found = this.stored.get(props.taskId);
    const benchWorkspaceId = this.benchWorkspaceOf(props.benchId);
    const claim = { ...props, benchWorkspaceId };
    if (
      found?.workspaceId !== props.workspaceId ||
      !TaskLeases.isClaimableBy(found, claim, this.messages)
    ) {
      return { kind: 'unavailable' };
    }
    const { capacity, used } = await this.benchSlots.usage(props);
    if (used + found.slotWeight > capacity) {
      return { kind: 'bench_full' };
    }
    const claudeTokenId = await this.claudeTokens.chooseFor({
      task: found,
      now: props.now,
    });
    if (claudeTokenId === null) {
      return { kind: 'no_claude_token' };
    }
    TaskLeases.start(found, { claudeTokenId, now: props.now });
    return { kind: 'claimed', task: structuredClone(found) };
  }

  async renew(
    props: TaskPlace & { claimId: string; now: Date },
  ): Promise<TaskLeaseResult> {
    const found = this.heldUnder(props);
    if (found === undefined) {
      return { kind: 'lease_lost' };
    }
    TaskLeases.extend(found, props.now);
    return { kind: 'held', task: structuredClone(found) };
  }

  async applyUpdate(props: TaskUpdateProps): Promise<TaskLeaseResult> {
    const found = this.heldUnder(props);
    if (found === undefined) {
      return { kind: 'lease_lost' };
    }

    const stale =
      props.seq !== undefined &&
      found.lastSeq !== null &&
      props.seq <= found.lastSeq;

    if (!stale) {
      TaskLeases.applyUpdate(found, props);
    }
    return { kind: 'held', task: structuredClone(found) };
  }

  async finish(props: TaskFinishProps): Promise<TaskFinishResult> {
    const found = this.stored.get(props.taskId);
    if (
      found?.workspaceId !== props.workspaceId ||
      found.claimId !== props.claimId ||
      found.benchId !== props.benchId
    ) {
      return { kind: 'lease_lost' };
    }
    if (!TaskLeases.isHeld(found)) {
      return {
        kind: 'ended',
        task: structuredClone(found),
        transitioned: false,
      };
    }

    TaskLeases.end(found, props);
    return { kind: 'ended', task: structuredClone(found), transitioned: true };
  }

  async requestCancel(props: TaskCancelProps): Promise<Task | null> {
    const found = this.stored.get(props.taskId);
    if (found?.workspaceId !== props.workspaceId || !TaskLeases.isHeld(found)) {
      return null;
    }
    found.cancelRequestedAt ??= props.now;
    if (props.revoked) {
      TaskLeases.recordRevocation(found, props.now);
    }
    return structuredClone(found);
  }

  async cancelQueued(props: TaskCancelProps): Promise<Task | null> {
    const found = this.stored.get(props.taskId);
    if (
      found?.workspaceId !== props.workspaceId ||
      !TaskLeases.isUnheldAndOpen(found)
    ) {
      return null;
    }
    found.state = 'cancelled';
    found.endedAt = props.now;
    found.failureReason = props.revoked ? 'credentials_revoked' : null;
    found.failureMessage = null;
    return structuredClone(found);
  }

  lapsed(now: Date): Promise<Task[]> {
    return this.limits.lapsed(now);
  }

  overTime(now: Date): Promise<Task[]> {
    return this.limits.overTime(now);
  }

  silent(now: Date): Promise<Task[]> {
    return this.limits.silent(now);
  }

  async orphaned(): Promise<Task[]> {
    return this.select(
      (task) =>
        task.benchId === null &&
        openTaskStates.some((state) => state === task.state),
      'queuedAt',
    );
  }

  async queuedWithBench(): Promise<Task[]> {
    return this.select(
      (task) => task.benchId !== null && task.state === 'queued',
      'queuedAt',
    );
  }

  async failBySweep(props: TaskSweepFailureProps): Promise<Task | null> {
    const found = this.stored.get(props.taskId);
    if (found === undefined || !TaskLeases.isAsSwept(found, props)) {
      return null;
    }
    TaskLeases.fail(found, props);
    found.endedAt = props.now;
    found.claimId = null;
    found.leaseExpiresAt = null;
    found.questionId = null;
    return structuredClone(found);
  }

  private heldUnder(props: TaskPlace & { claimId: string }) {
    const found = this.stored.get(props.taskId);
    return found?.workspaceId === props.workspaceId &&
      found.claimId === props.claimId &&
      TaskLeases.isHeld(found)
      ? found
      : undefined;
  }

  private select(
    fits: (task: Task) => boolean,
    orderBy: 'queuedAt' | 'endedAt' | 'leaseExpiresAt',
  ): Task[] {
    const time = (task: Task): number => task[orderBy]?.getTime() ?? 0;
    return [...this.stored.values()]
      .filter(fits)
      .sort((left, right) => time(left) - time(right))
      .map((task) => structuredClone(task));
  }

  private static of(thread: ThreadPlace): (task: Task) => boolean {
    return (task) =>
      task.workspaceId === thread.workspaceId &&
      task.threadId === thread.threadId;
  }
}
