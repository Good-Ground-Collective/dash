import { z } from 'zod';
import {
  chatEffortSchema,
  type ChatModelOption,
  type SlashCommand,
} from '#lib/api/tasks/task-chat-contracts.ts';
import { chatTaskId, chatThreadId } from '#support/tasks/chat/stub-chat-ids.ts';

export const stubChatSettingsSchema = z.object({
  model: z.string().nullable().optional(),
  effort: chatEffortSchema.nullable().optional(),
});

export const stubChatOptionsPropsSchema = z.object({
  publish: z.custom<(frame: { type: string; data: object }) => void>(
    (value) => value instanceof Function,
  ),
});

export type StubChatOptionsProps = z.input<typeof stubChatOptionsPropsSchema>;

const models: readonly ChatModelOption[] = [
  {
    id: 'default',
    resolvedModel: 'claude-sonnet-5',
    name: 'Default',
    effortLevels: ['low', 'medium', 'high'],
  },
  {
    id: 'opus',
    resolvedModel: 'claude-opus-5',
    name: 'Opus',
    effortLevels: ['low', 'medium', 'high', 'xhigh', 'max'],
  },
  {
    id: 'haiku',
    resolvedModel: 'claude-haiku-5',
    name: 'Haiku',
    effortLevels: [],
  },
];

const commands: readonly SlashCommand[] = [
  {
    name: 'compact',
    description: 'Summarise the chat so far.',
    argumentHint: '',
    aliases: [],
  },
  {
    name: 'clear',
    description: 'Forget the chat so far.',
    argumentHint: '',
    aliases: ['reset'],
  },
  {
    name: 'review',
    description: 'Review a pull request.',
    argumentHint: '<pull request>',
    aliases: [],
  },
];

/**
 * The stub chat's model, effort and commands. Until `offer` or `choose` is taken, its chat view
 * has none of their fields and it has no commands route, as an older Mission Control.
 */
export class StubChatOptions {
  private readonly publish: (frame: { type: string; data: object }) => void;
  private answered = false;
  private supported = false;
  private offeredModels: readonly ChatModelOption[] = [];
  private offeredCommands: readonly SlashCommand[] | null = null;
  private currentModel: string | null = null;
  private model: string | null = null;
  private effort: string | null = null;
  private reads = 0;

  constructor(props: StubChatOptionsProps) {
    this.publish = stubChatOptionsPropsSchema.parse(props).publish;
  }

  get commandReads(): number {
    return this.reads;
  }

  reset(): void {
    this.answered = false;
    this.supported = false;
    this.offeredModels = [];
    this.offeredCommands = null;
    this.currentModel = null;
    this.model = null;
    this.effort = null;
    this.reads = 0;
  }

  /**
   * Takes the `offer` control and publishes `task.session-options-updated`: the bench takes
   * settings unless `support=0`, the models are those named in `models=` or all of `default`,
   * `opus` and `haiku`, the commands those named in `commands=` or all of `compact`, `clear` and
   * `review`, and the model in use `current=`, or the default's.
   */
  offer(query: URLSearchParams): void {
    const named = (key: string) => query.get(key)?.split(',');
    const modelIds = named('models');
    const commandNames = named('commands');

    this.answered = true;
    this.supported = query.get('support') !== '0';
    this.offeredModels = models.filter(
      ({ id }) => modelIds?.includes(id) ?? true,
    );
    this.offeredCommands = commands.filter(
      ({ name }) => commandNames?.includes(name) ?? true,
    );
    this.currentModel = query.get('current') ?? 'claude-sonnet-5';

    this.publish({
      type: 'task.session-options-updated',
      data: { taskId: chatTaskId, threadId: chatThreadId },
    });
  }

  /**
   * Takes the `choose` control: stores the `model=` and `effort=` given, an empty one as the
   * default, as a message sent from another tab would. The chat then reports the task changed.
   */
  choose(query: URLSearchParams): void {
    const given = (key: string) => {
      const value = query.get(key);
      return value === null ? undefined : value || null;
    };
    this.keep(
      stubChatSettingsSchema.parse({
        model: given('model'),
        effort: given('effort'),
      }),
    );
  }

  /** Whether the bench can't take what `settings` names. */
  refuses(settings: z.infer<typeof stubChatSettingsSchema>): boolean {
    const named = Object.values(settings).some((value) => value !== undefined);
    return named && !this.supported;
  }

  /** Stores what `settings` names, and answers whether the choice changed. */
  keep(settings: z.infer<typeof stubChatSettingsSchema>): boolean {
    const model = settings.model === undefined ? this.model : settings.model;
    const effort =
      settings.effort === undefined ? this.effort : settings.effort;
    const changed = model !== this.model || effort !== this.effort;

    this.model = model;
    this.effort = effort;
    this.answered ||= changed;
    return changed;
  }

  /** What `GET /api/tasks/:taskId` adds to the chat view. */
  view() {
    if (!this.answered) return {};
    return {
      model: this.model,
      effort: this.effort,
      chatSettingsSupported: this.supported,
      models: this.offeredModels,
      currentModel: this.currentModel,
    };
  }

  /** Answers `GET .../commands`, and counts the read. */
  readCommands() {
    this.reads += 1;
    return this.offeredCommands === null
      ? { status: 404, body: { code: 'NOT_FOUND' } }
      : { status: 200, body: { commands: this.offeredCommands } };
  }
}
