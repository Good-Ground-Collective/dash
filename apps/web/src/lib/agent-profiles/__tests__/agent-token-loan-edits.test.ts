import { describe, expect, it } from 'vitest';
import type { TokenChoice } from '#lib/agent-profiles/agent-profile-view.ts';
import { AgentTokenLoanEdits } from '#lib/agent-profiles/agent-token-loan-edits.ts';
import { BrokenTokenPinError } from '#lib/agent-profiles/broken-token-pin-error.ts';

/** A token of the owner's, unlent unless a test says otherwise. */
class Choice {
  static of(id: string, changes: Partial<TokenChoice> = {}): TokenChoice {
    return {
      id,
      label: id,
      lastFour: 'a1b2',
      broken: false,
      lent: false,
      pinned: false,
      fiveHour: null,
      ...changes,
    };
  }
}

const tokens = [
  Choice.of('pinned', { lent: true, pinned: true }),
  Choice.of('lent', { lent: true }),
  Choice.of('spare'),
  Choice.of('revoked', { broken: true }),
];

describe('AgentTokenLoanEdits', () => {
  it('lends a token and keeps the rest as they were', () => {
    expect(
      AgentTokenLoanEdits.lend({ tokens, claudeTokenId: 'spare', lent: true }),
    ).toEqual([
      { claudeTokenId: 'pinned', pinned: true },
      { claudeTokenId: 'lent', pinned: false },
      { claudeTokenId: 'spare', pinned: false },
    ]);
  });

  it('takes a pinned token back, pin and all', () => {
    expect(
      AgentTokenLoanEdits.lend({
        tokens,
        claudeTokenId: 'pinned',
        lent: false,
      }),
    ).toEqual([{ claudeTokenId: 'lent', pinned: false }]);
  });

  it('moves the pin, lending the token it moves to', () => {
    expect(
      AgentTokenLoanEdits.pin({ tokens, claudeTokenId: 'spare', pinned: true }),
    ).toEqual([
      { claudeTokenId: 'pinned', pinned: false },
      { claudeTokenId: 'lent', pinned: false },
      { claudeTokenId: 'spare', pinned: true },
    ]);
  });

  it('unpins and leaves the token lent', () => {
    expect(
      AgentTokenLoanEdits.pin({
        tokens,
        claudeTokenId: 'pinned',
        pinned: false,
      }),
    ).toEqual([
      { claudeTokenId: 'lent', pinned: false },
      { claudeTokenId: 'pinned', pinned: false },
    ]);
  });

  it('refuses to pin a broken token', () => {
    expect(() =>
      AgentTokenLoanEdits.pin({
        tokens,
        claudeTokenId: 'revoked',
        pinned: true,
      }),
    ).toThrow(BrokenTokenPinError);
  });
});

describe('AgentTokenLoanEdits from an out-of-date page', () => {
  it('lending a token that is already lent and pinned keeps its pin', () => {
    expect(
      AgentTokenLoanEdits.lend({ tokens, claudeTokenId: 'pinned', lent: true }),
    ).toEqual([
      { claudeTokenId: 'pinned', pinned: true },
      { claudeTokenId: 'lent', pinned: false },
    ]);
  });

  it('unpinning a token that is no longer lent leaves the loans as they are', () => {
    expect(
      AgentTokenLoanEdits.pin({
        tokens,
        claudeTokenId: 'spare',
        pinned: false,
      }),
    ).toEqual([
      { claudeTokenId: 'pinned', pinned: true },
      { claudeTokenId: 'lent', pinned: false },
    ]);
  });
});
