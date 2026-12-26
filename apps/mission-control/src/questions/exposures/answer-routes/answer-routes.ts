import { agentAnswer } from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { questionAnswerRequestSchema } from '#src/questions/contracts/question-answer-request.ts';
import {
  answerForbiddenResponseSchema,
  answerRefusedResponseSchema,
  questionClosedResponseSchema,
} from '#src/questions/contracts/answer-responses/answer-responses.ts';
import {
  QuestionClosedError,
  QuestionExpiredError,
  QuestionSignInRequiredError,
} from '#src/questions/errors.ts';
import type { AgentQuestionAnswering } from '#src/questions/services/agent-question-answering/agent-question-answering.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import { SignedInMember } from '#src/workspaces/services/signed-in-member/signed-in-member.ts';

const answerRoutesPropsSchema = z.object({
  answering: z.custom<AgentQuestionAnswering>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
});

/**
 * `POST /api/needs-you/:id/answer`, for a signed-in person in their active workspace: answers the question asked under a
 * Needs you item of the workspace with the `agent.answer` Dash writes. The body is JSON from a Dash web origin only,
 * and a question that is no longer open, or a permission ask past its `expiresAt`, answers 409 with how it ended. A permission
 * ask answered by anyone but the agent's owner or whoever started the work answers 403 `PERMISSION_ASK_NOT_YOURS`.
 */
export class AnswerRoutes {
  private readonly answering: AgentQuestionAnswering;
  private readonly members: SignedInMember;

  constructor(props: z.input<typeof answerRoutesPropsSchema>) {
    const parsed = answerRoutesPropsSchema.parse(props);
    this.answering = parsed.answering;
    this.members = new SignedInMember(parsed);
  }

  register(app: ZodFastifyInstance): void {
    app.post(
      '/api/needs-you/:id/answer',
      {
        config: RouteWrites.browser(),
        errorHandler: (error, _request, reply) => {
          if (
            error instanceof QuestionClosedError ||
            error instanceof QuestionExpiredError
          ) {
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
            403: answerForbiddenResponseSchema,
            409: z.union([
              questionClosedResponseSchema,
              answerRefusedResponseSchema,
            ]),
          },
        },
      },
      async (request) => {
        const member = await this.members.inActiveWorkspace(request);
        if (member === null) {
          throw new QuestionSignInRequiredError();
        }
        return this.answering.answer({
          itemId: request.params.id,
          userId: member.userId,
          workspaceId: member.workspaceId,
          request: request.body,
        });
      },
    );
  }
}
