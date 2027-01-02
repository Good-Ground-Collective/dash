import { knownTaskEffortLevels } from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';
import type {
  ChatEffort,
  ChatMessageSettings,
  ChatModelOption,
  ChatTask,
} from '#lib/api/tasks/task-chat-contracts.ts';
import { TaskChatRefusals } from '#lib/tasks/chat/task-chat-refusals.ts';

/** The listed model that stands for choosing none. */
const defaultModelId = 'default';

export const chatTaskReaderSchema = z
  .custom<() => ChatTask | null>((value) => value instanceof Function)
  .describe(
    'Reads the chat task as the page last loaded it, `null` while it has none.',
  );

export const chatModelSveltePropsSchema = z.object({
  task: chatTaskReaderSchema,
});

export type ChatModelSvelteProps = z.input<typeof chatModelSveltePropsSchema>;

/**
 * The model and effort of one chat: what the person picked over what Mission Control stores. A
 * pick waits for the next message. Once a message takes it, what was sent shows until the page
 * loads the chat task again. Read the properties inside a reactive scope.
 */
export class ChatModelSvelte {
  private readonly task: () => ChatTask | null;
  private picks = $state.raw<ChatMessageSettings>({});
  private sent = $state.raw<{
    over: ChatTask;
    settings: ChatMessageSettings;
  } | null>(null);
  private refusedOver = $state.raw<ChatTask | null>(null);

  constructor(props: ChatModelSvelteProps) {
    this.task = chatModelSveltePropsSchema.parse(props).task;
  }

  /**
   * Whether the chat's bench takes a chosen model and effort. A refusal that says it does not
   * counts until the chat task is loaded again.
   */
  get supported(): boolean {
    const task = this.task();
    if (task === null || task === this.refusedOver) return false;
    return task.chatSettingsSupported;
  }

  get models(): readonly ChatModelOption[] {
    return this.task()?.models ?? [];
  }

  /** The id of the chosen model, `null` for the default. */
  get model(): string | null {
    return ChatModelSvelte.withoutDefault(this.shown.model);
  }

  /** The chosen effort, which may be a level this web does not know, `null` for the default. */
  get effort(): string | null {
    return this.shown.effort;
  }

  /** The listed model that is chosen, or `null` when it is not listed. */
  get chosen(): ChatModelOption | null {
    return this.listed(this.model);
  }

  /**
   * The listed model the session says it is using, or `null`. Of two that run it, one other
   * than the default is preferred.
   */
  get inUse(): ChatModelOption | null {
    const current = this.task()?.currentModel ?? null;
    if (current === null) return null;
    const running = this.models.filter(
      ({ resolvedModel }) => resolvedModel === current,
    );
    return (
      running.find(({ id }) => id !== defaultModelId) ?? running[0] ?? null
    );
  }

  /** The effort levels the chosen model takes that this web knows, lowest first. */
  get effortLevels(): readonly ChatEffort[] {
    const taken = this.chosen?.effortLevels ?? [];
    return knownTaskEffortLevels.filter((level) => taken.includes(level));
  }

  /** What is stored, under what was sent and not yet loaded, under what is picked. */
  private get shown() {
    const task = this.task();
    return {
      model: task?.model ?? null,
      effort: task?.effort ?? null,
      ...this.sentOver(task),
      ...this.picks,
    };
  }

  /** Picks a model by its id. An effort the model does not take goes back to the default. */
  choose(model: string | null): void {
    const picked = ChatModelSvelte.withoutDefault(model);
    const effort = this.effort;
    const dropped =
      effort !== null &&
      !(this.listed(picked)?.effortLevels.includes(effort) ?? false);

    this.picks = {
      ...this.picks,
      model: picked,
      ...(dropped && { effort: null }),
    };
  }

  chooseEffort(effort: ChatEffort | null): void {
    this.picks = { ...this.picks, effort };
  }

  /**
   * Runs `send` with what was picked, or with `undefined` when nothing was or the bench takes
   * none. Once it resolves, the picks it took are forgotten, and one made meanwhile stays. When
   * it rejects, every pick stays.
   */
  async sendWithPicks(
    send: (settings: ChatMessageSettings | undefined) => Promise<void>,
  ): Promise<void> {
    const over = this.task();
    const picked = Object.keys(this.picks).length > 0;
    if (over === null || !this.supported || !picked) return send(undefined);

    const settings = { ...this.picks };
    try {
      await send(settings);
    } catch (error) {
      if (TaskChatRefusals.isNoChatSettings({ error })) this.refusedOver = over;
      throw error;
    }
    this.settle({ over, settings });
  }

  private sentOver(task: ChatTask | null): ChatMessageSettings {
    return this.sent !== null && this.sent.over === task
      ? this.sent.settings
      : {};
  }

  private settle(props: {
    over: ChatTask;
    settings: ChatMessageSettings;
  }): void {
    const { over, settings } = props;
    const left = { ...this.picks };
    if (left.model === settings.model) delete left.model;
    if (left.effort === settings.effort) delete left.effort;
    this.picks = left;

    if (this.task() !== over) return;
    this.sent = { over, settings: { ...this.sentOver(over), ...settings } };
  }

  private listed(model: string | null): ChatModelOption | null {
    const id = model ?? defaultModelId;
    return this.models.find((option) => option.id === id) ?? null;
  }

  private static withoutDefault(
    model: string | null | undefined,
  ): string | null {
    return model === defaultModelId ? null : (model ?? null);
  }
}
