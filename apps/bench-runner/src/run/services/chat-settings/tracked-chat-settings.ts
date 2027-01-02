import type { Options } from '@anthropic-ai/claude-agent-sdk/core';
import { z } from 'zod';

import type { MessageSettings } from '#src/protocol/contracts/settings/message-settings.schema.ts';
import type { StartLine } from '#src/protocol/contracts/start-line.schema.ts';
import type { LineWriter } from '#src/protocol/services/line-writer/line-writer.ts';
import type {
  ChatSettings,
  SettingsHandle,
} from '#src/run/services/chat-settings/chat-settings.ts';

const trackedChatSettingsPropsSchema = z.object({
  start: z
    .custom<Pick<StartLine, 'model' | 'effort' | 'resumeSessionId'>>()
    .describe('What the chat starts or resumes with.'),
  writer: z
    .custom<Pick<LineWriter, 'diagnostic'>>()
    .describe('Where a failed or slow change is reported.'),
  timeoutMs: z
    .number()
    .int()
    .positive()
    .describe(
      'How long after it arrived a message may still wait for its changes.',
    ),
});

/** A value of null is Claude Code's default, and undefined is one that is not known. */
interface InUse {
  model: string | null | undefined;
  effort: NonNullable<MessageSettings['effort']> | null | undefined;
}

type Setting = keyof InUse;

/**
 * Keeps what the session was last asked to use, so that only a difference is sent. Claude Code
 * answers requests in the order it gets them, so one that outlasts the time limit still lands and
 * is not sent again.
 */
export class TrackedChatSettings implements ChatSettings {
  private readonly props: z.output<typeof trackedChatSettingsPropsSchema>;
  private readonly inUse: InUse;
  private readonly latest: Partial<Record<Setting, symbol>> = {};
  private session: SettingsHandle | null = null;

  constructor(props: z.input<typeof trackedChatSettingsPropsSchema>) {
    this.props = trackedChatSettingsPropsSchema.parse(props);
    const { model, effort, resumeSessionId } = this.props.start;
    this.inUse = {
      model: model ?? (resumeSessionId === undefined ? null : undefined),
      effort: effort ?? null,
    };
  }

  startOptions(options: Options): Options {
    const chosen: Options = { ...options };
    delete chosen.model;
    delete chosen.effort;

    const { model, effort } = this.inUse;
    if (model) {
      chosen.model = model;
    }
    if (effort) {
      chosen.effort = effort;
    }
    return chosen;
  }

  /**
   * A resumed session given no model goes back to the one it had, so the default has to be asked
   * for. Effort is not restored on resume, so leaving it out is enough.
   */
  attach(session: SettingsHandle): void {
    this.session = session;
    if (
      this.props.start.resumeSessionId !== undefined &&
      this.inUse.model === null
    ) {
      void this.change('model', () => session.setModel(undefined));
    }
  }

  async apply(
    asked: MessageSettings | undefined,
    receivedAt: number,
  ): Promise<void> {
    const { model, effort } = asked ?? {};
    const { session } = this;
    const changes: Promise<void>[] = [];

    if (model !== undefined && model !== this.inUse.model) {
      this.inUse.model = model;
      if (session !== null) {
        changes.push(
          this.change('model', () => session.setModel(model ?? undefined)),
        );
      }
    }
    if (effort !== undefined && effort !== this.inUse.effort) {
      this.inUse.effort = effort;
      if (session !== null) {
        changes.push(
          this.change('effort', () =>
            session.applyFlagSettings({ effortLevel: effort }),
          ),
        );
      }
    }

    if (changes.length > 0) {
      await this.withinLimit(Promise.all(changes), receivedAt);
    }
  }

  /**
   * A refused change leaves the value in use unknown, so that the next message asking for it tries
   * again; one already overtaken by a later change says nothing about what is in use.
   */
  private async change(
    setting: Setting,
    send: () => Promise<void>,
  ): Promise<void> {
    const request = Symbol(setting);
    this.latest[setting] = request;
    try {
      await send();
    } catch (error) {
      if (this.latest[setting] === request) {
        this.inUse[setting] = undefined;
      }
      this.props.writer.diagnostic(
        `Changing the ${setting} failed: ${String(error)}`,
      );
    }
  }

  private async withinLimit(
    changes: Promise<unknown>,
    receivedAt: number,
  ): Promise<void> {
    const { timeoutMs, writer } = this.props;
    const limit = Promise.withResolvers<'late'>();
    const timer = setTimeout(
      () => {
        limit.resolve('late');
      },
      Math.max(0, receivedAt + timeoutMs - Date.now()),
    );

    const first = await Promise.race([changes, limit.promise]);
    clearTimeout(timer);
    if (first === 'late') {
      writer.diagnostic(
        `A message has waited ${String(timeoutMs)} ms for its settings; delivering it without an answer`,
      );
    }
  }
}
