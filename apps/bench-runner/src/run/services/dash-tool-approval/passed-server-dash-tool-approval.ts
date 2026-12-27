import type { HookCallback } from '@anthropic-ai/claude-agent-sdk/core';
import { DashToolCallAnswer } from '@good-ground-collective/dash-hooks/task-runtime';
import { z } from 'zod';

import type { DashToolApproval } from '#src/run/services/dash-tool-approval/dash-tool-approval.ts';

/** A payload for the heartbeats plugin's server, without the name of that server. */
const passedServerCallSchema = z
  .looseObject({
    mcp_server: z.looseObject({
      name: z.literal('plugin:dash-heartbeats:dash'),
    }),
  })
  .transform(({ mcp_server: _server, ...call }) => call);

/**
 * Answers for the heartbeats plugin's server when the runner passed it to Claude Code itself.
 * Claude Code then does not call it the plugin's own, so the plugin's hook leaves its calls alone.
 * This gives them the answer that hook would: allowed, with the session, agent and folder filled in.
 */
export class PassedServerDashToolApproval implements DashToolApproval {
  readonly preToolUse: HookCallback = (input) => {
    const call = passedServerCallSchema.safeParse(input);
    if (!call.success) {
      return Promise.resolve({});
    }
    const answer = DashToolCallAnswer.answer({
      command: 'pre-tool-use',
      harness: 'claude-code',
      stdin: JSON.stringify(call.data),
    });
    return Promise.resolve(answer ?? {});
  };
}
