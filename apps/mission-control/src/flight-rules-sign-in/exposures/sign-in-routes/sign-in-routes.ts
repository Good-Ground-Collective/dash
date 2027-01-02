import { z } from 'zod';

import {
  signInCallbackQuerySchema,
  signInRenewalRequestSchema,
  signInStartQuerySchema,
  signInTokenAnswerSchema,
  signInTokenRequestSchema,
} from '#src/flight-rules-sign-in/contracts/sign-in-requests.ts';
import {
  RedactingSignInErrorAnswers,
  type SignInErrorAnswers,
} from '#src/flight-rules-sign-in/exposures/sign-in-error-answers/sign-in-error-answers.ts';
import type { SignInFlow } from '#src/flight-rules-sign-in/services/sign-in-flow/sign-in-flow.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';

const bodyLimitBytes = 32 * 1024;

const signInRoutesPropsSchema = z.object({ flow: z.custom<SignInFlow>() });

/**
 * `GET /oauth/flight-rules/atlassian/start`, `GET .../callback`, `POST .../token` and
 * `POST .../refresh`. No Dash account is needed. The GETs serve no HEAD, which would count a
 * call and make a ticket.
 */
export class SignInRoutes {
  private readonly flow: SignInFlow;
  private readonly answers: SignInErrorAnswers =
    new RedactingSignInErrorAnswers();

  constructor(props: z.input<typeof signInRoutesPropsSchema>) {
    this.flow = signInRoutesPropsSchema.parse(props).flow;
  }

  /** Registers the routes on `app`, which must be a scope of their own: every answer in it is marked not to be stored or named as a referrer. */
  register(app: ZodFastifyInstance): void {
    app.addHook('onRequest', async (_request, reply) => {
      void reply.headers({
        'cache-control': 'no-store',
        'referrer-policy': 'no-referrer',
      });
    });
    this.registerPages(app);
    this.registerToken(app);
    this.registerRefresh(app);
  }

  private registerPages(app: ZodFastifyInstance): void {
    app.get(
      '/oauth/flight-rules/atlassian/start',
      {
        exposeHeadRoute: false,
        errorHandler: this.answers.page,
        schema: { querystring: signInStartQuerySchema },
      },
      async (request, reply) =>
        reply.redirect(this.flow.start(request.query), 302),
    );

    app.get(
      '/oauth/flight-rules/atlassian/callback',
      {
        exposeHeadRoute: false,
        errorHandler: this.answers.page,
        schema: { querystring: signInCallbackQuerySchema },
      },
      async (request, reply) =>
        reply.redirect(this.flow.callback(request.query), 302),
    );
  }

  private registerToken(app: ZodFastifyInstance): void {
    app.post(
      '/oauth/flight-rules/atlassian/token',
      {
        config: RouteWrites.machine(
          'flight-rules on a person’s computer trades its ticket for a login',
        ),
        bodyLimit: bodyLimitBytes,
        errorHandler: this.answers.json,
        schema: {
          body: signInTokenRequestSchema,
          response: { 200: signInTokenAnswerSchema },
        },
      },
      async (request) => this.flow.token(request.body),
    );
  }

  private registerRefresh(app: ZodFastifyInstance): void {
    app.post(
      '/oauth/flight-rules/atlassian/refresh',
      {
        config: RouteWrites.machine(
          'flight-rules on a person’s computer renews its login',
        ),
        bodyLimit: bodyLimitBytes,
        errorHandler: this.answers.json,
        schema: {
          body: signInRenewalRequestSchema,
          response: { 200: signInTokenAnswerSchema },
        },
      },
      async (request) => this.flow.renew(request.body),
    );
  }
}
