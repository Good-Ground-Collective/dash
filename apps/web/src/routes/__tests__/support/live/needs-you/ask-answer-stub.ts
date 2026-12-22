import type { IncomingMessage } from 'node:http';
import { z } from 'zod';
import { StubRequest } from '#support/stub-request.ts';
import type {
  StubAgentNeedsYouItem,
  StubNeedsYouItem,
} from './needs-you-items.ts';
import type { StubNeedsYouAsk } from './stub-needs-you-ask.ts';
import {
  type StubClosed,
  StubClosedQuestions,
} from './closed/stub-closed-questions.ts';

/** The shared event stream the stub publishes on. */
interface AskEvents {
  publish(frame: { type: string; data: object }): void;
}

interface StubJson {
  status: number;
  body: object;
}

const answerPath = /^\/api\/needs-you\/([^/]+)\/answer$/u;
const questionPath = /^\/api\/needs-you\/([^/]+)\/question$/u;

const modeSchema = z.enum([
  'ok',
  'fail',
  'fail-once',
  'conflict-dash',
  'conflict-terminal',
  'conflict-withdrawn',
  'conflict-cancelled',
  'conflict-expired',
]);

const closeSchema = z.object({
  question: z.string(),
  outcome: z.enum(['answered', 'withdrawn', 'cancelled']),
  answeredIn: z.enum(['dash', 'terminal', 'none']),
  reason: z.enum(['away-off', 'agent', 'none']),
});

const answerBodySchema = z.object({
  questionId: z.string(),
  answers: z.array(
    z.object({ selected: z.array(z.string()), other: z.string().optional() }),
  ),
  decision: z
    .object({
      behavior: z.enum(['allow', 'deny']),
      note: z.string().optional(),
    })
    .optional(),
});

type StubAnswerBody = z.infer<typeof answerBodySchema>;

type Closed = StubClosed;

const conflicts = {
  'conflict-dash': {
    outcome: 'answered',
    answeredIn: 'dash',
    answers: [{ question: 'Which columns?', selected: ['Tool', 'Started'] }],
  },
  'conflict-terminal': { outcome: 'answered', answeredIn: 'terminal' },
  'conflict-withdrawn': { outcome: 'withdrawn', answeredIn: 'terminal' },
  'conflict-cancelled': { outcome: 'cancelled', answeredIn: null },
  'conflict-expired': { outcome: 'withdrawn', answeredIn: null },
} satisfies Record<string, Closed>;

/**
 * The answering half of the Needs you stub. `GET /api/needs-you/:questionId/question` tells how a
 * question ended, keeping the ones answered or closed since the last `answer-mode`. `POST /api/needs-you/:id/answer` takes the answer by
 * default, closing the question as Mission Control does, and answers as `POST
 * /api/needs-you/__stub/answer-mode?mode=` says (which also forgets the answers received): `fail` answers 500 each time, `fail-once` answers 500
 * once, and each `conflict-` mode answers 409 with that closed state. `GET
 * /api/needs-you/__stub/answers` lists the answers received, and `POST
 * /api/needs-you/__stub/close?question=&outcome=&answeredIn=&reason=` closes a question from
 * somewhere else, as the terminal or the agent would.
 */
export class AskAnswerStub {
  private mode: z.infer<typeof modeSchema> = 'ok';
  private received: { itemId: string; body: StubAnswerBody }[] = [];
  private readonly closedQuestions = new StubClosedQuestions();
  private readonly items: () => Map<string, StubNeedsYouItem>;
  private readonly events: AskEvents;

  constructor(props: {
    items: () => Map<string, StubNeedsYouItem>;
    events: AskEvents;
  }) {
    this.items = props.items;
    this.events = props.events;
  }

  reset(): void {
    this.mode = 'ok';
    this.received = [];
    this.closedQuestions.clear();
  }

  async serve(props: {
    request: IncomingMessage;
    url: URL;
  }): Promise<StubJson> {
    const { pathname, searchParams } = props.url;
    if (pathname === '/api/needs-you/__stub/answer-mode') {
      this.mode = modeSchema.parse(searchParams.get('mode'));
      this.received = [];
      this.closedQuestions.clear();
      return { status: 200, body: { mode: this.mode } };
    }
    if (pathname === '/api/needs-you/__stub/answers') {
      return { status: 200, body: { answers: this.received } };
    }
    if (pathname === '/api/needs-you/__stub/close') {
      return this.closes(searchParams);
    }
    const asked = questionPath.exec(pathname)?.[1];
    if (asked !== undefined) return this.reads(asked);

    const itemId = answerPath.exec(pathname)?.[1] ?? '';
    const body = answerBodySchema.parse(
      JSON.parse(await StubRequest.body(props.request)),
    );
    return this.answers({ itemId, body });
  }

  private reads(questionId: string): StubJson {
    return this.find(questionId) === null
      ? this.closedQuestions.read(questionId)
      : StubClosedQuestions.open();
  }

  private answers(props: { itemId: string; body: StubAnswerBody }): StubJson {
    this.received.push(props);
    const { mode } = this;
    if (mode === 'fail' || mode === 'fail-once') {
      if (mode === 'fail-once') this.mode = 'ok';
      return { status: 500, body: { code: 'UNAVAILABLE' } };
    }
    if (mode !== 'ok') {
      return {
        status: 409,
        body: {
          statusCode: 409,
          code: 'QUESTION_CLOSED',
          error: 'Conflict',
          message: 'This question is no longer open to an answer.',
          closed: conflicts[mode],
        },
      };
    }

    const found = this.find(props.body.questionId);
    if (found === null) {
      return { status: 404, body: { code: 'QUESTION_NOT_FOUND' } };
    }
    const refused = this.refusal({ ask: found.ask, body: props.body });
    if (refused !== null) return refused;
    this.settle({
      ...found,
      closed: {
        outcome: 'answered',
        answeredIn: 'dash',
        answers: this.filled({ ask: found.ask, body: props.body }),
      },
      reason: null,
    });
    return {
      status: 200,
      body: { payload: { questionId: props.body.questionId } },
    };
  }

  /** What Mission Control refuses: a permission ask without a decision, a note on allow, a decision on any other question, and a permission ask past its expiry, which it answers as closed. */
  private refusal(props: {
    ask: StubNeedsYouAsk;
    body: StubAnswerBody;
  }): StubJson | null {
    const { ask, body } = props;
    const bad = { status: 400, body: { code: 'INVALID_ANSWER' } };
    if (ask.permission === undefined) {
      return body.decision === undefined ? null : bad;
    }

    if (body.decision === undefined) return bad;
    if (
      body.decision.behavior === 'allow' &&
      body.decision.note !== undefined
    ) {
      return bad;
    }

    if (Date.parse(ask.permission.expiresAt) > Date.now()) return null;

    return {
      status: 409,
      body: {
        statusCode: 409,
        code: 'QUESTION_CLOSED',
        error: 'Conflict',
        message: 'This question is no longer open to an answer.',
        closed: conflicts['conflict-expired'],
      },
    };
  }

  /** The answers the winning close carries, as Mission Control fills them for a decision: "Allow once" or "Deny" selected and the note as the free text. */
  private filled(props: {
    ask: StubNeedsYouAsk;
    body: StubAnswerBody;
  }): NonNullable<Closed['answers']> {
    const { ask, body } = props;
    const question = ask.questions[0]?.question ?? '';
    if (body.decision === undefined) {
      return body.answers.map((answer, index) => ({
        question: ask.questions[index]?.question ?? '',
        ...answer,
      }));
    }
    const selected = [
      body.decision.behavior === 'allow' ? 'Allow once' : 'Deny',
    ];
    return [
      body.decision.note === undefined
        ? { question, selected }
        : { question, selected, other: body.decision.note },
    ];
  }

  private closes(searchParams: URLSearchParams): StubJson {
    const input = closeSchema.parse({
      question: searchParams.get('question'),
      outcome: searchParams.get('outcome'),
      answeredIn: searchParams.get('answeredIn') ?? 'none',
      reason: searchParams.get('reason') ?? 'none',
    });
    const found = this.find(input.question);
    if (found === null) {
      return { status: 404, body: { code: 'QUESTION_NOT_FOUND' } };
    }
    this.settle({
      ...found,
      closed: {
        outcome: input.outcome,
        answeredIn: input.answeredIn === 'none' ? null : input.answeredIn,
      },
      reason: input.reason === 'none' ? null : input.reason,
    });
    return { status: 200, body: { closed: input.question } };
  }

  private find(
    questionId: string,
  ): { item: StubAgentNeedsYouItem; ask: StubNeedsYouAsk } | null {
    for (const item of this.items().values()) {
      if (item.kind !== 'needs_input' && item.kind !== 'stopped_responding') {
        continue;
      }
      const ask = item.asks?.find((entry) => entry.questionId === questionId);
      if (ask !== undefined) return { item, ask };
    }
    return null;
  }

  private settle(props: {
    item: StubAgentNeedsYouItem;
    ask: StubNeedsYouAsk;
    closed: Closed;
    reason: 'away-off' | 'agent' | null;
  }): void {
    const { item, ask } = props;
    this.closedQuestions.record({
      questionId: ask.questionId,
      ending: props.closed,
    });
    const remaining = (item.asks ?? []).filter(
      (entry) => entry.questionId !== ask.questionId,
    );
    if (remaining.length === 0) {
      this.items().delete(item.id);
      this.events.publish({
        type: 'needs-you.resolved',
        data: { ...item, resolvedAt: new Date().toISOString() },
      });
    } else {
      item.asks = remaining;
    }
    this.events.publish({
      type: 'question.closed',
      data: {
        questionId: ask.questionId,
        sessionId: item.sessionId,
        needsYouItemId: item.id,
        reason: props.reason,
        ...props.closed,
      },
    });
  }

  static serves(pathname: string): boolean {
    return (
      answerPath.test(pathname) ||
      questionPath.test(pathname) ||
      pathname === '/api/needs-you/__stub/answer-mode' ||
      pathname === '/api/needs-you/__stub/answers' ||
      pathname === '/api/needs-you/__stub/close'
    );
  }
}
