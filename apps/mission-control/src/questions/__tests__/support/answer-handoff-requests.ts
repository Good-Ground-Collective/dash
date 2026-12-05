import { z } from 'zod';

import { AgentAnswerEnvelopes } from '#src/questions/services/agent-question-answering/agent-answer-envelopes.ts';
import { AgentQuestionFixtures } from '#src/questions/__tests__/support/agent-question-fixtures.ts';
import type {
  MailboxResponse,
  QuestionsHarness,
} from '#src/questions/__tests__/support/questions-harness.ts';

const answersBodySchema = z.object({
  answers: z.array(z.object({ payload: z.object({ questionId: z.string() }) })),
});

const responseBodySchema = z.record(z.string(), z.json());

/** The forwarder's side of the answer hand-off, over a harness: fetch, acknowledge, and setting up an answered question. */
export class AnswerHandoffRequests {
  private readonly served: QuestionsHarness;

  constructor(props: { served: QuestionsHarness }) {
    this.served = props.served;
  }

  /** `GET /api/agents/:reporterName/mailbox/answers`, without a key when `authorization` is omitted. */
  async fetch(props: {
    reporterName: string;
    authorization?: string;
  }): Promise<MailboxResponse> {
    return this.send({
      method: 'GET',
      url: `/api/agents/${props.reporterName}/mailbox/answers`,
      authorization: props.authorization,
    });
  }

  /** `POST /api/agents/:reporterName/mailbox/answers/ack` with `body`. */
  async acknowledge(props: {
    reporterName: string;
    authorization?: string;
    body: unknown;
  }): Promise<MailboxResponse> {
    return this.send({
      method: 'POST',
      url: `/api/agents/${props.reporterName}/mailbox/answers/ack`,
      authorization: props.authorization,
      payload: JSON.stringify(props.body),
    });
  }

  /** Delivers a new question with `authorization`, then records `userId`'s answer to it in Dash, and answers the question's id. */
  async answered(props: {
    reporterName: string;
    authorization: string;
    userId: string;
  }): Promise<string> {
    const message = AgentQuestionFixtures.message();
    await this.served.deliver({
      reporterName: props.reporterName,
      authorization: props.authorization,
      messages: [message],
    });

    const question = await this.served.questions.find(message.id);
    if (question === null) {
      throw new Error(`Question ${message.id} was not stored`);
    }
    await this.served.questions.answer(
      message.id,
      AgentAnswerEnvelopes.answeredInDash({
        question,
        request: {
          questionId: message.id,
          answers: [{ selected: ['In memory'] }],
        },
      }),
      props.userId,
    );
    return message.id;
  }

  private async send(props: {
    method: 'GET' | 'POST';
    url: string;
    authorization: string | undefined;
    payload?: string;
  }): Promise<MailboxResponse> {
    const response = await this.served.app.inject({
      method: props.method,
      url: props.url,
      headers: {
        'content-type': 'application/json',
        authorization: props.authorization ?? '',
      },
      payload: props.payload ?? '',
    });
    return {
      statusCode: response.statusCode,
      body: responseBodySchema.parse(response.json()),
    };
  }

  /** The `payload.questionId` of each answer in a fetch response, in order. */
  static questionIdsOf(response: MailboxResponse): string[] {
    return answersBodySchema
      .parse(response.body)
      .answers.map((answer) => answer.payload.questionId);
  }
}
