import type { TokenChoice } from '#lib/agent-profiles/agent-profile-view.ts';
import { BrokenTokenPinError } from '#lib/agent-profiles/broken-token-pin-error.ts';
import type { AgentTokenLoan } from '#lib/api/claude-tokens/claude-token-contracts.ts';

/** How the tokens lent to an agent change. At most one of them is pinned. */
export class AgentTokenLoanEdits {
  /** Lends a token or takes it back, which also unpins it. */
  static lend(props: {
    tokens: readonly TokenChoice[];
    claudeTokenId: string;
    lent: boolean;
  }): AgentTokenLoan[] {
    const others = AgentTokenLoanEdits.current(props.tokens).filter(
      ({ claudeTokenId }) => claudeTokenId !== props.claudeTokenId,
    );
    return props.lent
      ? [...others, { claudeTokenId: props.claudeTokenId, pinned: false }]
      : others;
  }

  /**
   * Pins a token in place of any other, lending it if it isn't yet, or unpins it and leaves it
   * lent. Throws `BrokenTokenPinError` for a broken token.
   */
  static pin(props: {
    tokens: readonly TokenChoice[];
    claudeTokenId: string;
    pinned: boolean;
  }): AgentTokenLoan[] {
    const { claudeTokenId, pinned } = props;
    const broken = props.tokens.some(
      (token) => token.id === claudeTokenId && token.broken,
    );
    if (pinned && broken) {
      throw new BrokenTokenPinError(`Token ${claudeTokenId} is broken`);
    }

    const others = AgentTokenLoanEdits.current(props.tokens)
      .filter((loan) => loan.claudeTokenId !== claudeTokenId)
      .map((loan) => ({ ...loan, pinned: loan.pinned && !pinned }));
    return [...others, { claudeTokenId, pinned }];
  }

  private static current(tokens: readonly TokenChoice[]): AgentTokenLoan[] {
    return tokens
      .filter(({ lent }) => lent)
      .map(({ id, pinned }) => ({ claudeTokenId: id, pinned }));
  }
}
