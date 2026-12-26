import { stubViewer } from '#support/stub-request.ts';

/** How a question ended, as the stub's closed-question read tells it. */
export interface StubClosed {
  outcome: 'answered' | 'withdrawn' | 'cancelled';
  answeredIn: 'dash' | 'terminal' | null;
  answers?: {
    question: string;
    selected: string[];
    other?: string | undefined;
  }[];
}

interface StubJson {
  status: number;
  body: object;
}

/** The questions the stub has closed since its last reset, which `GET /api/needs-you/:questionId/question` tells the ending of. */
export class StubClosedQuestions {
  private readonly closed = new Map<
    string,
    { ending: StubClosed; closedAt: string }
  >();

  clear(): void {
    this.closed.clear();
  }

  record(props: { questionId: string; ending: StubClosed }): void {
    this.closed.set(props.questionId, {
      ending: props.ending,
      closedAt: new Date().toISOString(),
    });
  }

  /** The read of a closed question, or 404 for one the stub never closed. */
  read(questionId: string): StubJson {
    const record = this.closed.get(questionId);
    if (record === undefined) {
      return { status: 404, body: { code: 'QUESTION_NOT_FOUND' } };
    }

    const { ending } = record;
    const body = {
      status: ending.outcome,
      outcome: ending.outcome,
      answeredIn: ending.answeredIn,
      answeredAt: ending.answeredIn === 'dash' ? record.closedAt : null,
      closedAt: record.closedAt,
      answeredBy:
        ending.answeredIn === 'dash'
          ? { userId: stubViewer.id, name: stubViewer.name }
          : null,
    };
    return {
      status: 200,
      body:
        ending.answers === undefined
          ? body
          : { ...body, answers: ending.answers },
    };
  }

  /** The read of a question that is still open: it has no ending. */
  static open(): StubJson {
    return {
      status: 200,
      body: {
        status: 'open',
        outcome: null,
        answeredIn: null,
        answeredAt: null,
        closedAt: null,
        answeredBy: null,
      },
    };
  }
}
