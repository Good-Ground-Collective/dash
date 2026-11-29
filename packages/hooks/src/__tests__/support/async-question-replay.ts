import {
  type CodexPayload,
  CodexFixtures,
} from '#src/__tests__/support/codex-fixtures.js';

/** Events from the async-question Codex capture, plus other captured events spliced into its session. */
export class AsyncQuestionReplay {
  static readonly RUN = 'run4-request-user-input-async';

  /** The capture up to and including the instant tool result, with the question still open. */
  static questionOpen(): CodexPayload[] {
    return CodexFixtures.run(AsyncQuestionReplay.RUN).slice(0, 4);
  }

  static event(command: CodexPayload['command']): CodexPayload {
    return CodexFixtures.event(AsyncQuestionReplay.RUN, command);
  }

  /** The capture's `Stop` payload sent as the failed turn that ends the same session. */
  static failedTurn(): CodexPayload {
    const stop = AsyncQuestionReplay.event('stop');
    return {
      command: 'stop-failure',
      payload: { ...stop.payload, hook_event_name: 'StopFailure' },
    };
  }

  /** The capture's `SessionStart` payload with a different start `source`. */
  static sessionStartFrom(startSource: string): CodexPayload {
    const start = AsyncQuestionReplay.event('session-start');
    return {
      ...start,
      payload: { ...start.payload, source: startSource },
    };
  }

  static inSession(item: CodexPayload): CodexPayload {
    return CodexFixtures.inSession(item, AsyncQuestionReplay.sessionId());
  }

  static sessionId(): string {
    return AsyncQuestionReplay.event('session-start').payload.session_id;
  }

  static asSubagent(item: CodexPayload, agentId: string): CodexPayload {
    return {
      ...item,
      payload: { ...item.payload, agent_id: agentId, agent_type: 'default' },
    };
  }

  static permissionRequestAndResult(): CodexPayload[] {
    return [
      CodexFixtures.event('run3-permission-request', 'permission-request'),
      CodexFixtures.event('run3-permission-request', 'post-tool-use'),
    ].map((item) => AsyncQuestionReplay.inSession(item));
  }
}
