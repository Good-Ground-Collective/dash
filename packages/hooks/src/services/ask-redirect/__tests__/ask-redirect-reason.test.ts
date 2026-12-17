import { describe, expect, it } from 'vitest';

import { AskRedirectReason } from '#src/services/ask-redirect/ask-redirect-reason.js';
import { DashToolNames } from '#src/services/dash-tool-call/dash-tool-names.js';

describe('AskRedirectReason', () => {
  const reason = AskRedirectReason.text();

  it('names ask_human and get_answer by their full names', () => {
    expect(reason).toContain(DashToolNames.ASK_HUMAN);
    expect(reason).toContain(DashToolNames.GET_ANSWER);
  });

  it('tells the agent to ask the same questions, start the background wait, carry on and not retry', () => {
    expect(reason).toContain('Ask the same questions');
    expect(reason).toContain(
      '`dash-hooks await <questionId>` as a Bash call with run_in_background',
    );
    expect(reason).toContain('Carry on with any work that does not depend');
    expect(reason).toContain('Do not call AskUserQuestion again.');
  });

  it('gives a way out when the tool is missing or fails, including for a subagent', () => {
    expect(reason).toContain('is missing (look once with ToolSearch)');
    expect(reason).toContain('put the question in your reply instead');
    expect(reason).toContain(
      "A subagent's reply goes to the agent that started it.",
    );
  });
});
