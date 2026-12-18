import type {
  RememberInput,
  RememberOutput,
} from '@good-ground-collective/agentic-communication-standards';

import type { ToolServerScratch } from '#src/__tests__/support/tool-server-scratch/tool-server-scratch.js';
import {
  type ToolArguments,
  toolArgumentsSchema,
} from '#src/services/tool-server/tool-input/tool-arguments.js';
import type { ToolReply } from '#src/services/tool-server/tool-replies.js';
import { FileMissionScopeStore } from '#src/services/mission-scope/mission-scope-store.js';

/** What a hook adds to a `remember` call, beside what the model gave. */
export type HookedRememberInput = Partial<RememberInput> & {
  sessionId?: string;
  agentId?: string;
  agentType?: string;
  cwd?: string;
};

/** Calls of `remember` and the mission records they run under. */
export class RememberFixtures {
  static readonly SESSION = 'session-a';

  /** What a hook adds to a call from the main agent. */
  static readonly HOOKED = {
    sessionId: RememberFixtures.SESSION,
    agentId: 'agent-1',
  };

  /** The call as the tool server hands it to a tool: JSON only. */
  static args(call: HookedRememberInput): ToolArguments {
    return toolArgumentsSchema.parse(call);
  }

  /** The `noteId` of a reply that carries a result. */
  static noteIdOf(reply: ToolReply<RememberOutput>): string {
    if (!('structuredContent' in reply)) {
      throw new Error('The reply is an error, so it has no noteId');
    }
    return reply.structuredContent.noteId;
  }

  static observation(extra: HookedRememberInput = {}): HookedRememberInput {
    return {
      kind: 'observation',
      note: 'The relay keeps running after a test.',
      usefulWhen: 'A test hangs at the end.',
      ...RememberFixtures.HOOKED,
      ...extra,
    };
  }

  /** Records the mission the session runs, as a hook does when a mission starts. */
  static async mission(
    scratch: ToolServerScratch,
    mission: { kind: 'epic' | 'initiative'; id: string } = {
      kind: 'epic',
      id: '979',
    },
  ): Promise<void> {
    await new FileMissionScopeStore({ config: scratch.state.config }).record({
      sessionId: RememberFixtures.SESSION,
      harness: 'claude-code',
      cwd: scratch.state.directory,
      repository: 'acme/tracker',
      startedAt: '2026-12-05T10:00:00.000Z',
      ...mission,
    });
  }
}
