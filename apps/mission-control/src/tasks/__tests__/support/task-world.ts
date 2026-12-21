import type { ResearchThreadRepository } from '#src/tasks/repositories/research-threads/research-thread-repository.ts';
import type { TaskSettingsRepository } from '#src/tasks/repositories/task-settings/task-settings-repository.ts';
import type { TaskRepository } from '#src/tasks/repositories/tasks/task-repository.ts';

/** The three task repositories over one store, plus the removals that happen around them. */
export interface TaskWorld {
  threads: ResearchThreadRepository;
  tasks: TaskRepository;
  settings: TaskSettingsRepository;
  /** Removes the bench's service account, as deleting a bench does. */
  removeBench(benchId: string): Promise<void>;
  /** Deletes the person, as deleting an account does. */
  removeUser(userId: string): Promise<void>;
}
