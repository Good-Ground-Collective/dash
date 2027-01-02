import {
  type SiteAppCall,
  SiteAppCallRefusedError,
  type SiteAppCallVerifier,
  SiteAppKeysUnreachableError,
} from '@dash/integrations-core';
import type { FastifyError, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';

import type { JiraAppInstalls } from '#src/jira-app/services/jira-app-installs/jira-app-installs.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';

const jiraAppRoutesPropsSchema = z.object({
  verifier: z.custom<SiteAppCallVerifier>(),
  installs: z.custom<JiraAppInstalls>(),
});

/**
 * `POST /integrations/jira/app/events`, `/token` and `/uninstall`, where the Dash app for Jira
 * calls. A call's signature is checked, and what it says is kept, before its body is read. The
 * signature doesn't cover the body, so the body is drained and dropped. A call that is kept
 * answers 204 without waiting for Jira, and every refusal answers the same 401.
 */
export class JiraAppRoutes {
  private readonly verifier: SiteAppCallVerifier;
  private readonly installs: JiraAppInstalls;

  constructor(props: z.input<typeof jiraAppRoutesPropsSchema>) {
    const parsed = jiraAppRoutesPropsSchema.parse(props);
    this.verifier = parsed.verifier;
    this.installs = parsed.installs;
  }

  /** Registers the routes in their own scope, whose only body parser reads and drops any body. */
  register(app: ZodFastifyInstance): void {
    void app.register(async (scope) => {
      scope.removeAllContentTypeParsers();
      scope.addContentTypeParser('*', (_request, payload, done) => {
        payload.once('end', () => done(null)).once('error', done);
        payload.resume();
      });
      scope.addHook('onRequest', async (_request, reply) => {
        reply.header('cache-control', 'no-store');
      });
      scope.setErrorHandler((error: FastifyError, request, reply) =>
        this.answerFailure(error, request, reply),
      );
      this.route(scope);
    });
  }

  private route(scope: ZodFastifyInstance): void {
    const options = (act: (call: SiteAppCall) => Promise<void>) => ({
      config: RouteWrites.machine('the Dash app for Jira calls it'),
      onRequest: async (request: FastifyRequest) => {
        await act(await this.verifier.verifyCall({ headers: request.headers }));
      },
    });
    const received = options((call) => this.installs.received(call));
    const uninstalled = options((call) => this.installs.uninstalled(call));
    const done = async (_request: FastifyRequest, reply: FastifyReply) =>
      reply.code(204).send();

    scope.post('/integrations/jira/app/events', received, done);
    scope.post('/integrations/jira/app/token', received, done);
    scope.post('/integrations/jira/app/uninstall', uninstalled, done);
  }

  /** Logs a refusal's reason word, or else the error's name, and nothing else of the request or the error. */
  private answerFailure(
    error: FastifyError,
    request: FastifyRequest,
    reply: FastifyReply,
  ): FastifyReply {
    if (error instanceof SiteAppCallRefusedError) {
      request.log.warn({ reason: error.reason }, 'Refused a Jira app call');
      return reply.code(401).send({
        statusCode: 401,
        code: 'JIRA_APP_CALL_REFUSED',
        message: 'This call was not accepted.',
      });
    }

    request.log.error({ failure: error.name }, 'A Jira app call failed');
    if (error instanceof SiteAppKeysUnreachableError) {
      return reply.code(503).send({
        statusCode: 503,
        code: 'JIRA_APP_KEYS_UNREACHABLE',
        message: 'This call could not be checked. Try it again.',
      });
    }
    const statusCode = error.statusCode ?? 500;
    return reply.code(statusCode).send({
      statusCode,
      code: 'JIRA_APP_CALL_FAILED',
      message: 'This call was not handled.',
    });
  }
}
