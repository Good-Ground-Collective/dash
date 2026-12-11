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
  it('makes the one question heartbeat from PermissionRequest', () => {
    expect(Plans.for('permission-request', 'claude-code')?.draft.status).toBe(
      'question',
    );
  });

  it('makes none from the permission_prompt notification that follows, so a prompt is one heartbeat', () => {
    expect(Plans.for('notification', 'claude-code')).toBeUndefined();
  });

  it('still makes one from an MCP elicitation notification', () => {
    expect(
      Plans.for('notification', 'claude-code', {
        notification_type: 'elicitation_dialog',
      })?.draft.status,
    ).toBe('question');
  });

  it('makes none from PermissionRequest for AskUserQuestion, whose PreToolUse already made one', () => {
    expect(
      Plans.for('permission-request', 'claude-code', {
        tool_name: 'AskUserQuestion',
      }),
    ).toBeUndefined();
  });

  it('makes none from PostToolUseFailure', () => {
    expect(Plans.for('post-tool-use-failure', 'claude-code')).toBeUndefined();
  });
});

describe('HeartbeatMapper for a Codex permission request', () => {
  it('makes a question heartbeat, as before', () => {
    expect(Plans.for('permission-request', 'codex')?.draft.status).toBe(
      'question',
    );
  });
});
