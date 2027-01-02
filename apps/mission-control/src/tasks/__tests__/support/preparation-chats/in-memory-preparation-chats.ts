import { z } from 'zod';

import type { OpenPreparationChat } from '#src/tasks/contracts/preparation-chats/open-preparation-chat.ts';
import type { Task } from '#src/tasks/contracts/task.ts';
import { openTaskStates } from '#src/tasks/definitions/task-states/task-states.ts';
import type { PreparationChatRepository } from '#src/tasks/repositories/preparation-chats/preparation-chat-repository.ts';

const inMemoryPreparationChatsPropsSchema = z.object({
  stored: z.custom<Map<string, Task>>((value) => value instanceof Map),
});

/** The open preparation chats among tasks held in memory. */
export class InMemoryPreparationChats implements PreparationChatRepository {
  private readonly stored: Map<string, Task>;

  constructor(props: z.input<typeof inMemoryPreparationChatsPropsSchema>) {
    this.stored = inMemoryPreparationChatsPropsSchema.parse(props).stored;
  }

  async findOpen(props: {
    workspaceId: string;
    objectiveId: string;
  }): Promise<OpenPreparationChat | null> {
    return InMemoryPreparationChats.openIn(this.stored, props);
  }

  /** `findOpen` without waiting, so an insert can check and store in one step. */
  static openIn(
    stored: Map<string, Task>,
    props: { workspaceId: string; objectiveId: string },
  ): OpenPreparationChat | null {
    const open = [...stored.values()].find(
      (task) =>
        task.workspaceId === props.workspaceId &&
        task.preparationObjectiveId === props.objectiveId &&
        openTaskStates.some((state) => state === task.state),
    );
    return open === undefined
      ? null
      : { threadId: open.threadId, taskId: open.id };
  }
}
