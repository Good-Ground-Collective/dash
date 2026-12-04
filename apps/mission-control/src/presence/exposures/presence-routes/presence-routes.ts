import type { FastifyRequest } from 'fastify';
import { z } from 'zod';

import { AgentMismatchError } from '#src/agents/errors.ts';
import type { AgentAuthentication } from '#src/auth/exposures/api-key-authentication/api-key-authentication.ts';
import type { ServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import type { Identity } from '#src/auth/services/identity/identity.ts';
import { SignedInPerson } from '#src/auth/services/signed-in-person/signed-in-person.ts';
import { EntityTag } from '#src/benches/services/entity-tag/entity-tag.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import type { BrowserWriteGuard } from '#src/platform/exposures/http/browser-write-guard.ts';
import {
  presenceReporterParamsSchema,
  presenceSchema,
  presenceUpdateSchema,
} from '#src/presence/contracts/presence.ts';
import {
  PresenceOwnerNotFoundError,
  PresenceSignInRequiredError,
} from '#src/presence/errors.ts';
import type { PresenceKeeping } from '#src/presence/services/presence-keeping/presence-keeping.ts';

const presenceRoutesPropsSchema = z.object({
  presence: z.custom<PresenceKeeping>(),
  authentication: z.custom<AgentAuthentication>(),
  principals: z.custom<Pick<ServicePrincipalRepository, 'find'>>(),
  browserWrites: z.custom<BrowserWriteGuard>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
});

/**
 * Whether a person is away, which decides whether their agents' questions go to Dash.
 * `GET` and `PUT /api/people/me/presence` are for the signed-in person, and the `PUT` takes JSON
 * from a Dash web origin only. `GET` and `PUT /api/agents/:reporterName/presence` are for a key
 * with `heartbeat:write`, and read or write the flag of the person who owns the key. Every key
 * `GET` carries an `ETag`, and one sent back in `If-None-Match` answers 304 while nothing changed.
 */
export class PresenceRoutes {
  private readonly presence: PresenceKeeping;
  private readonly authentication: AgentAuthentication;
  private readonly principals: Pick<ServicePrincipalRepository, 'find'>;
  private readonly browserWrites: BrowserWriteGuard;
  private readonly person: SignedInPerson;

  constructor(input: z.input<typeof presenceRoutesPropsSchema>) {
    const props = presenceRoutesPropsSchema.parse(input);
    this.presence = props.presence;
    this.authentication = props.authentication;
    this.principals = props.principals;
    this.browserWrites = props.browserWrites;
    this.person = new SignedInPerson({ identity: props.identity });
  }

  register(app: ZodFastifyInstance): void {
    this.registerPersonRoutes(app);
    this.registerKeyRoutes(app);
  }

  private registerPersonRoutes(app: ZodFastifyInstance): void {
    app.get(
      '/api/people/me/presence',
      { schema: { response: { 200: presenceSchema } } },
      async (request) =>
        this.presence.read({ userId: await this.signedIn(request) }),
    );

    app.put(
      '/api/people/me/presence',
      {
        onRequest: this.browserWrites.hook(),
        schema: {
          body: presenceUpdateSchema,
          response: { 200: presenceSchema },
        },
      },
      async (request) =>
        this.presence.setAway({
          userId: await this.signedIn(request),
          away: request.body.away,
        }),
    );
  }

  private registerKeyRoutes(app: ZodFastifyInstance): void {
    app.get(
      '/api/agents/:reporterName/presence',
      {
        onRequest: this.authentication.require('heartbeat:write'),
        schema: {
          params: presenceReporterParamsSchema,
          response: { 200: presenceSchema, 304: z.null() },
        },
      },
      async (request, reply) => {
        const userId = await this.ownerOf(request, request.params.reporterName);
        const stored = await this.presence.read({ userId });
        const tag = EntityTag.of(stored);

        reply.header('etag', tag);
        reply.header('cache-control', 'private, no-cache');
        if (
          EntityTag.matches({ header: request.headers['if-none-match'], tag })
        ) {
          return reply.code(304).send(null);
        }
        return stored;
      },
    );

    app.put(
      '/api/agents/:reporterName/presence',
      {
        onRequest: this.authentication.require('heartbeat:write'),
        schema: {
          params: presenceReporterParamsSchema,
          body: presenceUpdateSchema,
          response: { 200: presenceSchema },
        },
      },
      async (request) =>
        this.presence.setAway({
          userId: await this.ownerOf(request, request.params.reporterName),
          away: request.body.away,
        }),
    );
  }

  private async signedIn(request: FastifyRequest): Promise<string> {
    const userId = await this.person.of(request);
    if (userId === null) {
      throw new PresenceSignInRequiredError();
    }
    return userId;
  }

  private async ownerOf(
    request: FastifyRequest,
    reporterName: string,
  ): Promise<string> {
    const caller = this.authentication.caller(request);
    if (
      caller.account.kind === 'agent' &&
      caller.account.agentName !== reporterName
    ) {
      throw new AgentMismatchError({
        own: caller.account.agentName,
        named: reporterName,
      });
    }

    const principal = await this.principals.find({ id: caller.principalId });
    if (principal === null) {
      throw new PresenceOwnerNotFoundError();
    }
    return principal.ownerUserId;
  }
}
