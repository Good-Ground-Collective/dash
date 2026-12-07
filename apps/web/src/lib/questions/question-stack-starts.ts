import type { OpenQuestion } from '#lib/needs-you/needs-you-item-kinds.ts';
import type { QuestionStackStart } from '#lib/questions/question-stack.ts';

/** Which card the question stack opens at. */
export class QuestionStackStarts {
  /** The card `start` names, or the first when it names none or none is open any more. A question names its own card, but an item names only the first card of its questions, as several questions can share one item. */
  static cardOf(props: {
    cards: readonly OpenQuestion[];
    start: QuestionStackStart | null;
  }): OpenQuestion | undefined {
    const { cards, start } = props;
    const named =
      start === null
        ? undefined
        : cards.find((card) =>
            'questionId' in start
              ? card.ask.questionId === start.questionId
              : card.item.id === start.itemId,
          );
    return named ?? cards[0];
  }
}
