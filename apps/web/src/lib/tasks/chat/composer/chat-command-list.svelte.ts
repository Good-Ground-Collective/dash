import { z } from 'zod';
import type { TaskChatReads } from '#lib/api/tasks/http-task-chat.ts';
import type { SlashCommand } from '#lib/api/tasks/task-chat-contracts.ts';

export const chatCommandListSveltePropsSchema = z.object({
  taskId: z.uuid(),
  reads: z.custom<Pick<TaskChatReads, 'commands'>>(
    (value) => value instanceof Object && 'commands' in value,
  ),
});

export type ChatCommandListSvelteProps = z.input<
  typeof chatCommandListSveltePropsSchema
>;

/**
 * The commands of one chat, read when the message box first has focus and again each time
 * `changed` is called after that. Of reads that overlap, the latest begun wins, and one that
 * fails leaves the list empty. Read `all` inside a reactive scope.
 */
export class ChatCommandListSvelte {
  private readonly taskId: string;
  private readonly reads: Pick<TaskChatReads, 'commands'>;
  private listed = $state.raw<readonly SlashCommand[]>([]);
  private focused = false;
  private begun = 0;

  constructor(props: ChatCommandListSvelteProps) {
    const valid = chatCommandListSveltePropsSchema.parse(props);
    this.taskId = valid.taskId;
    this.reads = valid.reads;
  }

  get all(): readonly SlashCommand[] {
    return this.listed;
  }

  boxFocused(): void {
    if (this.focused) return;
    this.focused = true;
    void this.read();
  }

  /** Reads again, unless the box has yet to have focus, which will read them then. */
  changed(): void {
    if (this.focused) void this.read();
  }

  private async read(): Promise<void> {
    const turn = ++this.begun;
    const commands = await this.reads
      .commands({ taskId: this.taskId })
      .catch(() => []);
    if (turn === this.begun) this.listed = commands;
  }
}
