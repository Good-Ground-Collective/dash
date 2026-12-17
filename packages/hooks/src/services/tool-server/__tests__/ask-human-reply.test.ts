import { describe, expect, it } from 'vitest';

import { AskHumanReply } from '#src/services/tool-server/ask-human-reply.js';

const questionId = '0198f3c2-7d5e-7a41-9b0c-3f2a6d1e8c55';

const howToWait = `Nothing delivers the answer to you by itself, and this call did not wait for it. Wait for it in the background: run \`dash-hooks await ${questionId}\` as a background command (a Bash call with run_in_background). It exits when the question is settled, which wakes you. Exit code 0 means answered, 2 timed out, 4 withdrawn or cancelled and 5 refused. Then call get_answer with questionId ${questionId} to read the reply.

Carry on with work that does not depend on the answer. Do not end your turn only to wait, and do not poll get_answer.`;

describe('AskHumanReply', () => {
  it('says the question is queued for delivery and how to wait for the answer', () => {
    expect(AskHumanReply.text({ questionId, undelivered: undefined })).toBe(
      `Question ${questionId} is queued in this machine's outbox, and the bench daemon or the relay delivers it to the owner in Dash.\n\n${howToWait}`,
    );
  });

  it('says nothing here will deliver the question when no bench daemon or relay configuration exists', () => {
    expect(
      AskHumanReply.text({ questionId, undelivered: 'unconfigured' }),
    ).toBe(
      `Question ${questionId} is saved on this machine, but nothing here will deliver it to Dash: no bench daemon is installed and the Dash relay has no configuration. The owner will not see it until Dash is set up here. If you need the answer now, ask in the terminal instead.\n\n${howToWait}`,
    );
  });

  it('says nothing here will deliver the question when Dash refused the key', () => {
    expect(AskHumanReply.text({ questionId, undelivered: 'halted' })).toBe(
      `Question ${questionId} is saved on this machine, but nothing here will deliver it to Dash: Dash refused this machine's key and the relay has stopped. The owner will not see it until the key is replaced. If you need the answer now, ask in the terminal instead.\n\n${howToWait}`,
    );
  });

  it("says nothing here will deliver the question when the relay's configuration is invalid", () => {
    expect(
      AskHumanReply.text({ questionId, undelivered: 'invalid-configuration' }),
    ).toBe(
      `Question ${questionId} is saved on this machine, but nothing here will deliver it to Dash: no bench daemon is installed and the Dash relay's configuration is invalid (the details are in hooks.log). The owner will not see it until the configuration is fixed. If you need the answer now, ask in the terminal instead.\n\n${howToWait}`,
    );
  });

  it('says the relay could not be started when delivery depends on it', () => {
    expect(
      AskHumanReply.text({ questionId, undelivered: 'relay-not-started' }),
    ).toBe(
      `Question ${questionId} is saved on this machine, but nothing here will deliver it to Dash: the Dash relay that delivers it could not be started (the details are in hooks.log). The owner will not see it until a relay runs. If you need the answer now, ask in the terminal instead.\n\n${howToWait}`,
    );
  });
});
