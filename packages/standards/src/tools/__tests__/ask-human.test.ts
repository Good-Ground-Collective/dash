import { describe, expect, it } from 'vitest';

import { AgentQuestionCheck } from '#src/messages/agent/agent-question-check.js';
import { askHuman } from '#src/tools/ask-human.js';

const questions = [
  {
    question: 'Which layout?',
    header: 'Layout',
    options: [{ label: 'Tabs' }, { label: 'Sidebar' }],
  },
];

describe('askHuman input', () => {
  it('drops the fields Dash fills in and the ones an agent must not set', () => {
    const parsed = askHuman.input.parse({
      context: 'Choosing the settings layout.',
      questions,
      blocking: true,
      sessionId: 's',
      agentId: 'x',
      harness: 'claude-code',
      toolUseId: 't',
      to: 'someone',
      permission: {
        tool: 'Bash',
        command: 'ls',
        cwd: '/x',
        expiresAt: '2026-12-17T10:00:00Z',
      },
    });

    expect(parsed).toEqual({
      context: 'Choosing the settings layout.',
      questions: [{ ...questions[0], multiSelect: false }],
      blocking: true,
    });
  });

  it('is judged by AgentQuestionCheck', () => {
    const input = askHuman.input.parse({
      context: 'Choosing.',
      blocking: true,
      questions: [{ ...questions[0], recommended: 'Nothing' }],
    });

    expect(AgentQuestionCheck.problems(input)).toEqual([
      {
        path: 'questions.0.recommended',
        message:
          'Question 1: the recommended answer “Nothing” is not one of its options.',
      },
    ]);
  });
});
