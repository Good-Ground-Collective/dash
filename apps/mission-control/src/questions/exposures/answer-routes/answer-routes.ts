import { agentAnswer } from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import { SignedInPerson } from '#src/auth/services/signed-in-person/signed-in-person.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import type { BrowserWriteGuard } from '#src/platform/exposures/http/browser-write-guard.ts';
import { questionAnswerRequestSchema } from '#src/questions/contracts/question-answer-request.ts';
import {
  QuestionClosedError,
  questionClosedResponseSchema,
  QuestionSignInRequiredError,
} from '#src/questions/errors.ts';
import type { AgentQuestionAnswering } from '#src/questions/services/agent-question-answering/agent-question-answering.ts';

const answerRoutesPropsSchema = z.object({
  answering: z.custom<AgentQuestionAnswering>(),
  browserWrites: z.custom<BrowserWriteGuard>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
});

/**
 * `POST /api/needs-you/:id/answer`, for a signed-in person: answers the question asked under a
 * Needs you item with the `agent.answer` Dash writes. The body is JSON from a Dash web origin only,
 * and a question that is no longer open answers 409 with how it ended.
 */
export class AnswerRoutes {
  private readonly answering: AgentQuestionAnswering;
  private readonly browserWrites: BrowserWriteGuard;
  private readonly person: SignedInPerson;

  constructor(props: z.input<typeof answerRoutesPropsSchema>) {
    const parsed = answerRoutesPropsSchema.parse(props);
    this.answering = parsed.answering;
    this.browserWrites = parsed.browserWrites;
    this.person = new SignedInPerson({ identity: parsed.identity });
  }

  register(app: ZodFastifyInstance): void {
    app.post(
      '/api/needs-you/:id/answer',
      {
        onRequest: this.browserWrites.hook(),
        errorHandler: (error, _request, reply) => {
          if (error instanceof QuestionClosedError) {
            return reply.code(409).send({
              statusCode: error.statusCode,
              code: error.code,
              error: 'Conflict',
              message: error.message,
              closed: error.closed,
            });
          }
          throw error;
        },
        schema: {
          params: z.object({ id: z.uuid() }),
          body: questionAnswerRequestSchema,
          response: {
            200: agentAnswer.schema,
            409: questionClosedResponseSchema,
          },
        },
      },
      async (request) => {
        const userId = await this.person.of(request);
        if (userId === null) {
          throw new QuestionSignInRequiredError();
        }
        return this.answering.answer({
          itemId: request.params.id,
          userId,
          request: request.body,
        });
      },
    );
  }
}
