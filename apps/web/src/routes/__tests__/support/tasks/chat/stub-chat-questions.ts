const chatQuestionId = 'c0000000-0000-4000-8000-000000000012';
/**
 * The question of the `ask-banner` item, asked after `chatQuestionId` when the chat asks two.
 */
export const chatNewerQuestionId = 'c0000000-0000-4000-8000-000000000013';

/**
 * A question of the chat, as `GET /api/tasks/:taskId` lists it.
 */
interface StubQuestion {
  questionId: string;
  needsYouItemId: null;
  askedAt: string;
  status: 'open' | 'answered';
  header: string;
  text: string;
  closedAt: string | null;
  answer: { selected: string[] }[] | null;
}

/**
 * The questions the stub's chat has asked, oldest first, open and answered.
 */
export class StubChatQuestions {
  private asked: StubQuestion[] = [];

  reset(): void {
    this.asked = [];
  }

  /**
   * Takes the `ask` control: opens the layout question, and with `two` the banner question after
   * it, or with `answered` closes whatever is open. `question` asks that question in place of the
   * layout one. Answers the state the task moves to.
   */
  ask(props: { query: URLSearchParams; now: () => string }): string {
    const { query, now } = props;
    if (query.get('answered') === '1') {
      this.settle({ closedAt: now() });
      return 'running';
    }
    this.open({
      questionId: query.get('question') ?? chatQuestionId,
      header: 'Layout',
      text: 'Which layout should the Benches page use for sessions?',
      askedAt: now(),
    });
    if (query.get('two') === '1') {
      this.open({
        questionId: chatNewerQuestionId,
        header: 'Policy file',
        text: 'Call it .github/merge-policy.yml?\n\n- **Yes** works',
        askedAt: now(),
      });
    }
    return 'waiting_on_you';
  }

  /**
   * Takes the `close` control: answers `question`, the layout one unless named, with `answer`.
   */
  close(props: { query: URLSearchParams; now: () => string }): string {
    const { query, now } = props;
    this.settle({
      questionId: query.get('question') ?? chatQuestionId,
      label: query.get('answer') ?? undefined,
      closedAt: now(),
    });
    return 'running';
  }

  view() {
    return {
      openQuestions: this.asked
        .filter(({ status }) => status === 'open')
        .map(({ questionId }) => ({ questionId }))
        .toReversed(),
      questions: this.asked,
    };
  }

  private open(props: {
    questionId: string;
    header: string;
    text: string;
    askedAt: string;
  }): void {
    this.asked.push({
      ...props,
      needsYouItemId: null,
      status: 'open',
      closedAt: null,
      answer: null,
    });
  }

  /**
   * Answers the question `questionId` with `label`, or every open one when no id is given.
   */
  private settle(props: {
    questionId?: string;
    label?: string | undefined;
    closedAt: string;
  }): void {
    this.asked = this.asked.map((question) => {
      const meant =
        props.questionId === undefined ||
        question.questionId === props.questionId;
      if (!meant || question.status !== 'open') return question;
      return {
        ...question,
        status: 'answered',
        closedAt: props.closedAt,
        answer:
          props.label === undefined ? null : [{ selected: [props.label] }],
      };
    });
  }
}
