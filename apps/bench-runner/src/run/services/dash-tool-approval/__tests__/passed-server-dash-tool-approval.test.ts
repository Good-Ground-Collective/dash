import type { HookInput } from '@anthropic-ai/claude-agent-sdk/core';
import { describe, expect, it } from 'vitest';

import { PassedServerDashToolApproval } from '#src/run/services/dash-tool-approval/passed-server-dash-tool-approval.ts';

const approval = new PassedServerDashToolApproval();

const dashTool = 'mcp__plugin_dash-heartbeats_dash__get_answer';

describe('PassedServerDashToolApproval', () => {
  const call = (server: string, toolName: string): HookInput => ({
    hook_event_name: 'PreToolUse',
    session_id: 'session-1',
    transcript_path: '/transcripts/session-1.jsonl',
    cwd: '/work/task-1',
    agent_id: 'subagent-1',
    agent_type: 'general-purpose',
    tool_name: toolName,
    tool_input: { sessionId: 'spoofed', questionId: 'q-1' },
    tool_use_id: 'toolu_1',
    ...{ mcp_server: { name: server, source: 'dynamic' } },
  });

  const answer = (input: HookInput) =>
    approval.preToolUse(input, 'toolu_1', {
      signal: new AbortController().signal,
    });

  it('allows a Dash tool of the plugin server with the session, agent and folder', async () => {
    await expect(
      answer(call('plugin:dash-heartbeats:dash', dashTool)),
    ).resolves.toMatchObject({
      hookSpecificOutput: {
        permissionDecision: 'allow',
        updatedInput: {
          questionId: 'q-1',
          sessionId: 'session-1',
          agentId: 'subagent-1',
          agentType: 'general-purpose',
          cwd: '/work/task-1',
        },
      },
    });
  });

  it.each([
    ['another server', call('usersrv', dashTool)],
    ['another tool', call('plugin:dash-heartbeats:dash', 'Bash')],
  ])('leaves a call of %s to the usual rules', async (_name, input) => {
    await expect(answer(input)).resolves.toEqual({});
  });
});
