import type { SessionStarters } from '#src/questions/repositories/session-starters/session-starters.ts';
import type { TaskClaudeTokens } from '#src/tasks/__tests__/support/claude-tokens/task-claude-tokens.ts';
import type { BenchSlotRepository } from '#src/tasks/slots/repositories/bench-slots/bench-slot-repository.ts';
import type { PreparationChatRepository } from '#src/tasks/repositories/preparation-chats/preparation-chat-repository.ts';
import type { ResearchThreadRepository } from '#src/tasks/repositories/research-threads/research-thread-repository.ts';
import type { TaskChatMessageRepository } from '#src/tasks/repositories/task-chat-messages/task-chat-message-repository.ts';
import type { TaskSessionOptionsRepository } from '#src/tasks/repositories/task-session-options/task-session-options-repository.ts';
import type { TaskImageRepository } from '#src/tasks/repositories/task-images/task-image-repository.ts';
import type { TaskTranscriptRepository } from '#src/tasks/repositories/task-transcript/task-transcript-repository.ts';
import type { TaskBenchSettingsRepository } from '#src/tasks/repositories/task-bench-settings/task-bench-settings-repository.ts';
import type { TaskSettingsRepository } from '#src/tasks/repositories/task-settings/task-settings-repository.ts';
import type { MissionRunControlRepository } from '#src/tasks/repositories/tasks/mission-run-control-repository.ts';
import type { ChatTaskRepository } from '#src/tasks/repositories/tasks/chat-task-repository.ts';
import type { TaskRepository } from '#src/tasks/repositories/tasks/task-repository.ts';

/** The task repositories over one store, plus the removals that happen around them. */
export interface TaskWorld {
  threads: ResearchThreadRepository;
  tasks: TaskRepository;
  chatTasks: ChatTaskRepository;
  preparationChats: PreparationChatRepository;
  missionRunControls: MissionRunControlRepository;
  settings: TaskSettingsRepository;
  transcript: TaskTranscriptRepository;
  chatMessages: TaskChatMessageRepository;
  images: TaskImageRepository;
  sessionOptions: TaskSessionOptionsRepository;
  benchSettings: TaskBenchSettingsRepository;
  benchSlots: BenchSlotRepository;
  claudeTokens: TaskClaudeTokens;
  starters: SessionStarters;
  /** Who saved the bench's settings last, or `null` once their account is deleted. */
  benchSettingsSavedBy(benchId: string): Promise<string | null>;
  /** Puts the bench in a workspace other than the founding one, as if it had been paired there. */
  moveBench(props: { benchId: string; workspaceId: string }): Promise<void>;
  /** Takes the person out of the founding workspace, as leaving it does. */
  leaveWorkspace(userId: string): Promise<void>;
  /** Marks the person's held tasks with no agent at `now`, as unlinking their GitHub account does. */
  revokeRunsOf(props: { userId: string; now: Date }): Promise<void>;
  /** Removes the bench's service account, as deleting a bench does. */
  removeBench(benchId: string): Promise<void>;
  /** Deletes the person, as deleting an account does, which is refused while they started a thread. */
  removeUser(userId: string): Promise<void>;
}
