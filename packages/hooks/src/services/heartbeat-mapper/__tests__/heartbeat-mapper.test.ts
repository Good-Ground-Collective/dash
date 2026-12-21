import { describe, expect, it } from 'vitest';

import { RecordedPayloads } from '#src/__tests__/support/recorded-payloads.js';
import type { HookCommand } from '#src/contracts/hook-event.js';
import { HookEventNames } from '#src/contracts/hook-event-names.js';
import type { HookHarness } from '#src/contracts/hook-harness.js';
import { hookInputSchema } from '#src/contracts/hook-input.js';
import { HeartbeatMapper } from '#src/services/heartbeat-mapper/heartbeat-mapper.js';

class Plans {
  static for(
    command: HookCommand,
    harness: HookHarness,
    overrides: { tool_name?: string; notification_type?: string } = {},
  ) {
    const payload = {
      ...RecordedPayloads.for(command, {
        cwd: '/tmp/none',
        transcriptPath: 'unused',
      }),
      ...overrides,
    };

    return HeartbeatMapper.plan({
      event: HookEventNames.fromCommand(command),
      harness,
      input: hookInputSchema.parse(payload),
    });
  }
}

describe('HeartbeatMapper for a Claude Code permission prompt', () => {
  it('makes none from PermissionRequest, which fires at once for every prompt', () => {
    expect(Plans.for('permission-request', 'claude-code')).toBeUndefined();
  });

  it('makes the one question heartbeat from the permission_prompt notification, with its message', () => {
    const plan = Plans.for('notification', 'claude-code');

    expect(plan?.draft.status).toBe('question');
    expect(plan?.draft.question).toEqual({
      text: 'Claude needs your permission to use Bash',
    });
  });

  it('marks that heartbeat to stand down for a live routed ask, and no other notification', () => {
    expect(Plans.for('notification', 'claude-code')?.yieldsToRoutedAsk).toBe(
      true,
    );
    expect(
      Plans.for('notification', 'claude-code', {
        notification_type: 'elicitation_dialog',
      })?.yieldsToRoutedAsk,
    ).toBe(false);
  });

  it('still makes one from an MCP elicitation notification', () => {
    expect(
      Plans.for('notification', 'claude-code', {
        notification_type: 'elicitation_dialog',
      })?.draft.status,
    ).toBe('question');
  });

  it('makes none from PostToolUseFailure', () => {
    expect(Plans.for('post-tool-use-failure', 'claude-code')).toBeUndefined();
  });
});

describe('HeartbeatMapper for a Codex permission request', () => {
  it('makes a question heartbeat, as before, that never yields to a routed ask', () => {
    const plan = Plans.for('permission-request', 'codex');

    expect(plan?.draft.status).toBe('question');
    expect(plan?.yieldsToRoutedAsk).toBeUndefined();
  });
});

describe('HeartbeatMapper task id', () => {
  const input = hookInputSchema.parse(
    RecordedPayloads.for('user-prompt-submit', {
      cwd: '/tmp/none',
      transcriptPath: 'unused',
    }),
  );
  const plan = (taskId?: string) =>
    HeartbeatMapper.plan({
      event: 'UserPromptSubmit',
      harness: 'claude-code',
      input,
      taskId,
    });

  it('puts the task id on the heartbeat when the session serves a task', () => {
    expect(plan('task-1')?.draft.taskId).toBe('task-1');
  });

  it('leaves it off otherwise', () => {
    expect(plan()?.draft.taskId).toBeUndefined();
  });
});
