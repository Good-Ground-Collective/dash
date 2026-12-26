/** Where a question's card sits in its chat, for whatever jumps to it. */
export class ChatDecisionAnchor {
  private static readonly FIRST_CHOICE =
    '[data-part="question-option"], [data-part="permission-bar"] button';
  /** A chat drawn as a window, whose transcript scrolls inside it. */
  private static readonly CHAT_WINDOW =
    '[data-part="task-chat"][data-chat-layout="window"]';

  static id(questionId: string): string {
    return `decision-${questionId}`;
  }

  /**
   * Scrolls the chat to the question's card and focuses its first option, where it shows. A chat
   * drawn as a window is brought whole below the page's sticky bar first. `false` when the page
   * draws no card for it.
   */
  static reveal(props: {
    page: Pick<Document, 'getElementById'>;
    questionId: string;
  }): boolean {
    const card = props.page.getElementById(
      ChatDecisionAnchor.id(props.questionId),
    );
    if (card === null) return false;

    card.scrollIntoView({ block: 'start' });
    card
      .closest(ChatDecisionAnchor.CHAT_WINDOW)
      ?.scrollIntoView({ block: 'start' });
    const choice = card.querySelector<HTMLElement>(
      ChatDecisionAnchor.FIRST_CHOICE,
    );
    choice?.focus({ preventScroll: true });
    choice?.scrollIntoView({ block: 'nearest' });
    return true;
  }
}
