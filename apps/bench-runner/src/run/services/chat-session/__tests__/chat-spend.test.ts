import { describe, expect, it } from 'vitest';

import { ChatSpend } from '#src/run/services/chat-session/chat-spend.ts';

describe('ChatSpend', () => {
  it('reports neither field before a turn ends', () => {
    const spend = new ChatSpend();

    expect(spend.fields).toEqual({ costUsd: undefined, numTurns: undefined });
  });

  it('reports one result as it is', () => {
    const spend = new ChatSpend();

    spend.record({ costUsd: 0.25, numTurns: 3 });

    expect(spend.fields).toEqual({ costUsd: 0.25, numTurns: 3 });
  });

  it('takes the last cost unchanged and sums the turns of two results', () => {
    const spend = new ChatSpend();

    spend.record({ costUsd: 0.25, numTurns: 3 });
    spend.record({ costUsd: 0.5, numTurns: 2 });

    expect(spend.fields).toEqual({ costUsd: 0.5, numTurns: 5 });
  });

  it('keeps the last known cost when a result carries none', () => {
    const spend = new ChatSpend();

    spend.record({ costUsd: 0.25, numTurns: 3 });
    spend.record({ costUsd: undefined, numTurns: 1 });

    expect(spend.fields).toEqual({ costUsd: 0.25, numTurns: 4 });
  });

  it('sums turns across a result that carries no turn count', () => {
    const spend = new ChatSpend();

    spend.record({ costUsd: 0.25, numTurns: 3 });
    spend.record({ costUsd: 0.5, numTurns: undefined });

    expect(spend.fields).toEqual({ costUsd: 0.5, numTurns: 3 });
  });
});
