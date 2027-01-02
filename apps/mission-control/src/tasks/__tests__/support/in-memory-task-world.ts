import { z } from 'zod';

import type { ChatMessage } from '#src/tasks/contracts/task-transcript.ts';
import type { ResearchThread, Task } from '#src/tasks/contracts/task.ts';
import type { TaskSettings } from '#src/tasks/contracts/task-settings/task-settings.ts';
import { InMemoryLentClaudeTokenStore } from '#src/agent-profiles/__tests__/support/claude-tokens/in-memory-lent-claude-token-store.ts';
import { TaskClaudeTokens } from '#src/tasks/__tests__/support/claude-tokens/task-claude-tokens.ts';
import {
  taskBenchOwners,
  taskIds,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import { FoundingMembers } from '#src/workspaces/__tests__/support/founding-members.ts';
import type { InMemoryWorkspaces } from '#src/workspaces/__tests__/support/in-memory-workspaces.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { InMemoryResearchThreads } from '#src/tasks/__tests__/support/in-memory-research-threads.ts';
import {
  InMemoryTaskBenchSettings,
  type StoredTaskBenchSettings,
} from '#src/tasks/__tests__/support/bench-settings/in-memory-task-bench-settings.ts';
import { InMemoryBenchSlots } from '#src/tasks/__tests__/support/bench-settings/in-memory-bench-slots.ts';
import { InMemoryTaskSettings } from '#src/tasks/__tests__/support/in-memory-task-settings.ts';
import { InMemoryMissionRunControls } from '#src/tasks/__tests__/support/missions/in-memory-mission-run-controls.ts';
import { InMemoryPreparationChats } from '#src/tasks/__tests__/support/preparation-chats/in-memory-preparation-chats.ts';
import { InMemoryChatTasks } from '#src/tasks/__tests__/support/chat/in-memory-chat-tasks.ts';
import { InMemoryTaskChatMessages } from '#src/tasks/__tests__/support/chat/in-memory-task-chat-messages.ts';
import {
  InMemoryTaskSessionOptions,
  type StoredSessionOptions,
} from '#src/tasks/__tests__/support/chat/in-memory-task-session-options.ts';
import {
  InMemoryTaskTranscript,
  type HeldTranscriptLine,
} from '#src/tasks/__tests__/support/chat/in-memory-task-transcript.ts';
import { InMemoryTaskImages } from '#src/tasks/__tests__/support/images/in-memory-task-images.ts';
import type { TaskImage } from '#src/tasks/images/contracts/task-image.ts';
import { InMemoryRunJiraAccess } from '#src/tasks/__tests__/support/jira-runs/in-memory-run-jira-access.ts';
import { InMemoryTasks } from '#src/tasks/__tests__/support/in-memory-tasks.ts';
import { InMemorySessionStarters } from '#src/tasks/__tests__/support/services/in-memory-session-starters.ts';
import { TaskLeases } from '#src/tasks/__tests__/support/task-leases.ts';
import type { TaskWorld } from '#src/tasks/__tests__/support/task-world.ts';
import { ThreadStarterKeptError } from '#src/tasks/__tests__/support/people/thread-starter-kept-error.ts';

const inMemoryTaskWorldPropsSchema = z.object({
  benchOwners: z
    .custom<Map<string, string>>((value) => value instanceof Map)
    .default(() => new Map(taskBenchOwners)),
  people: z
    .custom<Map<string, string>>((value) => value instanceof Map)
    .default(
      () =>
        new Map([
          [taskIds.ada, 'Ada'],
          [taskIds.grace, 'Grace'],
        ]),
    ),
  workspaces: z
    .custom<InMemoryWorkspaces>()
    .default(() => FoundingMembers.of([taskIds.ada, taskIds.grace])),
});

/** The task repositories in memory, with the cascades the database applies when a bench or a person is deleted. */
export class InMemoryTaskWorld implements TaskWorld {
  readonly threads: InMemoryResearchThreads;
  readonly tasks: InMemoryTasks;
  readonly runJiraAccess: InMemoryRunJiraAccess;
  readonly starters: InMemorySessionStarters;
  readonly chatTasks: InMemoryChatTasks;
  readonly missionRunControls: InMemoryMissionRunControls;
  readonly settings: InMemoryTaskSettings;
  readonly transcript: InMemoryTaskTranscript;
  readonly chatMessages: InMemoryTaskChatMessages;
  readonly images: InMemoryTaskImages;
  readonly benchSettings: InMemoryTaskBenchSettings;
  readonly benchSlots: InMemoryBenchSlots;
  readonly claudeTokens: TaskClaudeTokens;
  /** Where `claudeTokens` keeps the loans, for a test that takes one back. */
  readonly lentStore: InMemoryLentClaudeTokenStore;

  readonly workspaces: InMemoryWorkspaces;
  private readonly threadRows = new Map<string, ResearchThread>();
  private readonly taskRows = new Map<string, Task>();
  private readonly settingRows = new Map<string, TaskSettings>();
  private readonly transcriptRows: HeldTranscriptLine[] = [];
  private readonly messageRows: ChatMessage[] = [];
  private readonly imageRows: TaskImage[] = [];
  private readonly sessionOptionRows = new Map<string, StoredSessionOptions>();
  private readonly benchSettingRows = new Map<
    string,
    StoredTaskBenchSettings
  >();
  private readonly benchOwners: Map<string, string>;
  private readonly benchWorkspaces = new Map<string, string>();
  private readonly people: Map<string, string>;

  constructor(props: z.input<typeof inMemoryTaskWorldPropsSchema> = {}) {
    const parsed = inMemoryTaskWorldPropsSchema.parse(props);
    this.benchOwners = parsed.benchOwners;
    this.workspaces = parsed.workspaces;
    this.people = parsed.people;
    const benchWorkspaceOf = (benchId: string) =>
      this.benchWorkspaceOf(benchId);
    this.lentStore = new InMemoryLentClaudeTokenStore({
      workspaces: this.workspaces,
    });
    this.claudeTokens = new TaskClaudeTokens({
      store: this.lentStore,
    });
    this.threads = new InMemoryResearchThreads({
      stored: this.threadRows,
      tasks: this.taskRows,
    });
    this.benchSettings = new InMemoryTaskBenchSettings({
      stored: this.benchSettingRows,
      benchWorkspaceOf,
    });
    this.benchSlots = new InMemoryBenchSlots({
      stored: this.taskRows,
      benchSettings: this.benchSettings,
    });
    this.tasks = new InMemoryTasks({
      stored: this.taskRows,
      threads: this.threadRows,
      benchOwners: this.benchOwners,
      benchWorkspaceOf,
      benchSettings: this.benchSettings,
      claudeTokens: this.claudeTokens,
      benchSlots: this.benchSlots,
      messages: this.messageRows,
    });
    this.runJiraAccess = new InMemoryRunJiraAccess({ stored: this.taskRows });
    this.chatTasks = new InMemoryChatTasks({
      stored: this.taskRows,
      benchOwners: this.benchOwners,
    });
    this.missionRunControls = new InMemoryMissionRunControls({
      stored: this.taskRows,
    });
    this.settings = new InMemoryTaskSettings({
      stored: this.settingRows,
      benchWorkspaceOf,
    });
    this.transcript = new InMemoryTaskTranscript({
      stored: this.transcriptRows,
      messages: this.messageRows,
      people: this.people,
    });
    this.chatMessages = new InMemoryTaskChatMessages({
      stored: this.messageRows,
      transcript: this.transcript,
      tasks: this.taskRows,
    });
    this.images = new InMemoryTaskImages({ stored: this.imageRows });
    this.starters = new InMemorySessionStarters({ stored: this.taskRows });
  }

  get sessionOptions(): InMemoryTaskSessionOptions {
    return new InMemoryTaskSessionOptions({
      tasks: this.taskRows,
      stored: this.sessionOptionRows,
    });
  }

  get preparationChats(): InMemoryPreparationChats {
    return new InMemoryPreparationChats({ stored: this.taskRows });
  }

  /** Records a bench account the owner holds, as the database does for the account a pairing creates. */
  addBench(props: { benchId: string; ownerUserId: string }): void {
    this.benchOwners.set(props.benchId, props.ownerUserId);
  }

  /** The workspace of the bench, or `null` for one that is not there. */
  benchWorkspaceOf(benchId: string): string | null {
    return this.benchOwners.has(benchId)
      ? (this.benchWorkspaces.get(benchId) ?? foundingWorkspaceId)
      : null;
  }

  async moveBench(props: {
    benchId: string;
    workspaceId: string;
  }): Promise<void> {
    this.benchWorkspaces.set(props.benchId, props.workspaceId);
  }

  async leaveWorkspace(userId: string): Promise<void> {
    this.workspaces.removeMember({
      userId,
      workspaceId: foundingWorkspaceId,
    });
  }

  async benchSettingsSavedBy(benchId: string): Promise<string | null> {
    return this.benchSettingRows.get(benchId)?.updatedBy ?? null;
  }

  async revokeRunsOf(props: { userId: string; now: Date }): Promise<void> {
    for (const task of this.taskRows.values()) {
      if (
        task.ownerUserId === props.userId &&
        task.agentId === null &&
        TaskLeases.isHeld(task)
      ) {
        task.credentialsRevokedAt ??= props.now;
      }
    }
  }

  async removeBench(benchId: string): Promise<void> {
    this.benchOwners.delete(benchId);
    this.benchWorkspaces.delete(benchId);
    for (const task of this.taskRows.values()) {
      if (task.benchId === benchId) {
        task.benchId = null;
      }
    }
    for (const settings of this.settingRows.values()) {
      if (settings.defaultBenchId === benchId) {
        settings.defaultBenchId = null;
      }
    }
    for (const [key, row] of this.benchSettingRows) {
      if (row.benchId === benchId) {
        this.benchSettingRows.delete(key);
      }
    }
  }

  async removeUser(userId: string): Promise<void> {
    if (
      [...this.threadRows.values()].some(
        (thread) => thread.ownerUserId === userId,
      )
    ) {
      throw new ThreadStarterKeptError();
    }
    for (const [benchId, ownerId] of this.benchOwners) {
      if (ownerId === userId) {
        this.benchOwners.delete(benchId);
      }
    }
    for (const [key, settings] of this.settingRows) {
      if (settings.ownerUserId === userId) {
        this.settingRows.delete(key);
      }
    }
    this.forgetAuthor(userId);
  }

  private forgetAuthor(userId: string): void {
    this.people.delete(userId);
    for (const row of [...this.taskRows.values(), ...this.messageRows]) {
      if (row.authorUserId === userId) {
        row.authorUserId = null;
      }
    }
    for (const row of this.benchSettingRows.values()) {
      if (row.updatedBy === userId) {
        row.updatedBy = null;
      }
    }
  }
}
