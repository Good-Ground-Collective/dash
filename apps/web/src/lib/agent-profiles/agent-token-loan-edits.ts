import type { TokenChoice } from '#lib/agent-profiles/agent-profile-view.ts';
import { BrokenTokenPinError } from '#lib/agent-profiles/broken-token-pin-error.ts';
import type { AgentTokenLoan } from '#lib/api/claude-tokens/claude-token-contracts.ts';

/** How the tokens lent to an agent change. At most one of them is pinned. */
export class AgentTokenLoanEdits {
  /**
   * Lends a token or takes it back, which also unpins it. Lending a token that is already lent
   * changes nothing.
   */
  static lend(props: {
    tokens: readonly TokenChoice[];
    claudeTokenId: string;
    lent: boolean;
  }): AgentTokenLoan[] {
    const { claudeTokenId, lent } = props;
    const loans = AgentTokenLoanEdits.current(props.tokens);
    if (!lent) {
      return loans.filter((loan) => loan.claudeTokenId !== claudeTokenId);
    }
    return loans.some((loan) => loan.claudeTokenId === claudeTokenId)
      ? loans
      : [...loans, { claudeTokenId, pinned: false }];
  }

  /**
   * Pins a token in place of any other, lending it if it isn't yet, or unpins it and leaves it
   * lent. Unpinning a token that isn't lent changes nothing. Throws `BrokenTokenPinError` for
   * pinning a broken token.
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

    const loans = AgentTokenLoanEdits.current(props.tokens);
    if (
      !pinned &&
      !loans.some((loan) => loan.claudeTokenId === claudeTokenId)
    ) {
      return loans;
    }

    const others = loans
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
