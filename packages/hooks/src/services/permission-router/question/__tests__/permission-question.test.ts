import { agentQuestion } from '@good-ground-collective/agentic-communication-standards';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { AskScenario } from '#src/__tests__/support/ask-scenario/ask-scenario.js';
import { PermissionScenario } from '#src/__tests__/support/permission-scenario/permission-scenario.js';
import { PermissionQuestion } from '#src/services/permission-router/question/permission-question.js';
import { toolCallInputSchema } from '#src/services/permission-router/tool-call/tool-call-input.js';

let scenario: PermissionScenario;

beforeEach(async () => {
  scenario = new PermissionScenario();
  await scenario.setUp();
});

afterEach(async () => {
  await scenario.remove();
});

class Built {
  static question(extra: Record<string, string> = {}) {
    return PermissionQuestion.build({
      call: toolCallInputSchema.parse(
        scenario.permissionStdin({ extra: { ...extra } }),
      ),
      command: 'touch ~/probe',
      now: AskScenario.NOW,
      waitMs: 15 * 60_000,
    });
  }
}

describe('PermissionQuestion', () => {
  it('is a blocking agent.question with one question offering exactly "Allow once" and "Deny"', () => {
    const question = Built.question();

    expect(question.schemaVersion).toBe(agentQuestion.version);
    expect(question.payload).toMatchObject({
      sessionId: AskScenario.SESSION,
      harness: 'claude-code',
      blocking: true,
      links: { repository: 'acme/widgets', branch: 'feat/example' },
      questions: [
        {
          multiSelect: false,
          options: [{ label: 'Allow once' }, { label: 'Deny' }],
        },
      ],
    });
    expect(question.payload.questions).toHaveLength(1);
    expect(question.payload).not.toHaveProperty('toolUseId');
  });

  it('carries the tool, the command, the working directory and an expiry 15 minutes ahead', () => {
    expect(Built.question().payload.permission).toEqual({
      tool: 'Bash',
      command: 'touch ~/probe',
      cwd: scenario.workspace,
      expiresAt: '2026-12-04T10:15:00.000Z',
    });
  });

  it('leaves the reason out when the hook input has none', () => {
    expect(Built.question().payload.permission).not.toHaveProperty('reason');
  });

  it('carries the reason when the hook input has one', () => {
    expect(
      Built.question({ reason: 'The guard asks first' }).payload.permission
        ?.reason,
    ).toBe('The guard asks first');
  });
});
