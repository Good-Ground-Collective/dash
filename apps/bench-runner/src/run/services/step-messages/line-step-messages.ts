import { setImmediate } from 'node:timers/promises';

import type { HookCallback } from '@anthropic-ai/claude-agent-sdk/core';
import { z } from 'zod';

import type { LineWriter } from '#src/protocol/services/line-writer/line-writer.ts';
import type { StepMessages } from '#src/run/services/step-messages/step-messages.ts';

const lineStepMessagesPropsSchema = z.object({
  writer: z.custom<Pick<LineWriter, 'write'>>().describe('Where asks go.'),
  timeoutMs: z
    .number()
    .int()
    .positive()
    .describe('The longest a step is held for its messages.'),
});

export class LineStepMessages implements StepMessages {
  private readonly props: z.output<typeof lineStepMessagesPropsSchema>;
  private readonly heldSteps = new Map<number, () => void>();
  private lastAskId = 0;

  constructor(props: z.input<typeof lineStepMessagesPropsSchema>) {
    this.props = lineStepMessagesPropsSchema.parse(props);
  }

  /**
   * The answer arrives just behind the messages, which the SDK is still passing to Claude Code, so
   * the hook gives up one turn of the event loop before it lets the step's result go.
   */
  readonly afterStep: HookCallback = async (input, _toolUseId, { signal }) => {
    if (input.agent_id === undefined) {
      const askId = ++this.lastAskId;
      this.props.writer.write({
        type: 'messages.wanted',
        mode: 'once',
        askId,
      });
      await this.untilAnswered(askId, signal);
      await setImmediate();
    }
    return {};
  };

  askWhileIdle(): void {
    this.props.writer.write({ type: 'messages.wanted', mode: 'idle' });
  }

  answered(askId?: number): void {
    if (askId !== undefined) {
      this.heldSteps.get(askId)?.();
    }
  }

  private untilAnswered(askId: number, signal: AbortSignal): Promise<void> {
    return new Promise((resolve) => {
      const release = () => {
        clearTimeout(timer);
        signal.removeEventListener('abort', release);
        this.heldSteps.delete(askId);
        resolve();
      };
      const timer = setTimeout(release, this.props.timeoutMs);
      signal.addEventListener('abort', release);
      this.heldSteps.set(askId, release);
    });
  }
}
