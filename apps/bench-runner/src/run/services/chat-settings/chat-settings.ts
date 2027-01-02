import type { Options } from '@anthropic-ai/claude-agent-sdk/core';

import type { MessageSettings } from '#src/protocol/contracts/settings/message-settings.schema.ts';
import type { AgentQueryHandle } from '#src/run/definitions/agent-query/agent-query.ts';

/** The calls of a session that change its model and effort. */
export type SettingsHandle = Pick<
  AgentQueryHandle,
  'setModel' | 'applyFlagSettings'
>;

/** The model and effort of one chat, as its start line and then its messages ask for them. */
export interface ChatSettings {
  /** The session's options, with what messages asked for before the session existed. */
  startOptions(options: Options): Options;
  /** Takes the session started with `startOptions`; later changes are made on it. */
  attach(session: SettingsHandle): void;
  /**
   * Asks for what differs from what is in use. Resolves once the session answered or the time
   * limit since `receivedAt` passed, and never rejects; a failure or a timeout is written as a
   * diagnostic. Messages that arrived together so share one limit.
   */
  apply(asked: MessageSettings | undefined, receivedAt: number): Promise<void>;
}
