import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk/core';
import { z } from 'zod';

import type { LineWriter } from '#src/protocol/services/line-writer/line-writer.ts';
import type { FailedWork } from '#src/run/definitions/work-outcome/work-outcome.ts';
import type { SdkMessageTranslator } from '#src/run/services/sdk-message-translator/sdk-message-translator.ts';
import type { SessionObserver } from '#src/run/services/session-observer/session-observer.ts';
import type { RunContext } from '#src/run/services/task-run/agent-run-options/run-context.ts';

const sdkSessionObserverPropsSchema = z.object({
  translator: z
    .custom<SdkMessageTranslator>()
    .describe('Turns SDK messages into protocol lines.'),
  writer: z.custom<LineWriter>().describe('Where protocol lines go.'),
});

export class SdkSessionObserver implements SessionObserver {
  private readonly props: z.output<typeof sdkSessionObserverPropsSchema>;

  constructor(props: z.input<typeof sdkSessionObserverPropsSchema>) {
    this.props = sdkSessionObserverPropsSchema.parse(props);
  }

  observe(
    message: SDKMessage,
    run: Pick<RunContext, 'start' | 'facts'>,
  ): FailedWork | null {
    const { start, facts } = run;
    const isFirstSession = facts.sessionId === undefined;
    const session = this.props.translator.session(message);
    if (session !== null) {
      facts.sessionId = session.sessionId;
      facts.pluginErrors = session.pluginErrors;
      this.props.writer.write(session);
    }

    const rateLimit = this.props.translator.rateLimit(message);
    if (rateLimit !== null) {
      this.props.writer.write(rateLimit);
    }

    const refused =
      start.boxed !== undefined && isFirstSession
        ? this.refusedBypass(message)
        : null;
    return refused ?? this.props.translator.failure(message);
  }

  /**
   * How a boxed run fails when its first `init` says Claude Code is not bypassing permissions, as
   * when settings disable that mode. Later turns may change the mode, as plan mode does.
   */
  private refusedBypass(message: SDKMessage): FailedWork | null {
    if (
      message.type !== 'system' ||
      message.subtype !== 'init' ||
      message.permissionMode === 'bypassPermissions'
    ) {
      return null;
    }
    return {
      kind: 'failed',
      failureCode: 'runner_error',
      errors: [
        `Claude Code did not start in bypassPermissions mode, it reported ${message.permissionMode} mode. Check for settings that disable bypass mode.`,
      ],
    };
  }
}
