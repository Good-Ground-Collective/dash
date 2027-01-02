import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';

import {
  AtlassianUnavailableError,
  SignInEndedError,
  SignInRefusedError,
  SignInThrottledError,
} from '#src/flight-rules-sign-in/errors.ts';

/** An error Fastify raises over a request it can't take, such as a body that is too large. */
const requestFaultSchema = z.object({
  statusCode: z.number().int().min(400).max(499),
});

interface ErrorAnswer {
  statusCode: number;
  code:
    | SignInRefusedError['code']
    | SignInEndedError['code']
    | SignInThrottledError['code']
    | AtlassianUnavailableError['code']
    | 'INVALID_REQUEST'
    | 'INTERNAL_ERROR';
  message: string;
}

export interface SignInErrorAnswers {
  /** Answers a person's browser with a short plain text page. */
  page(error: Error, request: FastifyRequest, reply: FastifyReply): void;
  /** Answers a program with JSON that carries a `code`. */
  json(error: Error, request: FastifyRequest, reply: FastifyReply): void;
}

/**
 * The error handlers of the sign-in routes. Fastify's own handler logs the error it is given,
 * which can quote a request, so these log only class names and statuses, and no refusal.
 * No answer repeats anything the caller sent.
 */
export class RedactingSignInErrorAnswers implements SignInErrorAnswers {
  readonly page = (
    error: Error,
    request: FastifyRequest,
    reply: FastifyReply,
  ): void => {
    const { statusCode, message } = this.answerTo(error, request, reply);
    void reply
      .code(statusCode)
      .type('text/plain; charset=utf-8')
      .send(`${message}\n`);
  };

  readonly json = (
    error: Error,
    request: FastifyRequest,
    reply: FastifyReply,
  ): void => {
    const answer = this.answerTo(error, request, reply);
    void reply.code(answer.statusCode).send(answer);
  };

  /** Also logs what the operator needs, and sets `retry-after` on a 429. */
  private answerTo(
    error: Error,
    request: FastifyRequest,
    reply: FastifyReply,
  ): ErrorAnswer {
    if (error instanceof SignInThrottledError) {
      void reply.header('retry-after', String(error.retryAfterSeconds));
      return this.answerOf(error);
    }
    if (error instanceof AtlassianUnavailableError) {
      request.log.warn(error.failure, 'Jira sign-in: Atlassian gave no login');
      return this.answerOf(error);
    }
    if (
      error instanceof SignInRefusedError ||
      error instanceof SignInEndedError
    ) {
      return this.answerOf(error);
    }

    const fault = requestFaultSchema.safeParse(error);
    if (!fault.success) {
      request.log.error(
        {
          errorName: error.constructor.name,
        },
        'Jira sign-in failed',
      );
      return {
        statusCode: 500,
        code: 'INTERNAL_ERROR',
        message: 'The sign-in failed.',
      };
    }
    if (fault.data.statusCode === 400) {
      return this.answerOf(new SignInRefusedError());
    }
    return {
      statusCode: fault.data.statusCode,
      code: 'INVALID_REQUEST',
      message: 'This request was not accepted.',
    };
  }

  private answerOf(
    error:
      | SignInRefusedError
      | SignInEndedError
      | SignInThrottledError
      | AtlassianUnavailableError,
  ): ErrorAnswer {
    const { statusCode, code, message } = error;
    return { statusCode, code, message };
  }
}
