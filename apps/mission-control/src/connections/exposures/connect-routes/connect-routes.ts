import type { ConnectFlow } from '@dash/integrations-core';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { ConnectListener } from '#src/connections/contracts/connect-listener.ts';
import {
  callbackQuerySchema,
  type ConnectErrorReason,
  type ConnectOutcome,
  connectQuerySchema,
  connectStatusSchema,
  setupQuerySchema,
} from '#src/connections/contracts/connections.ts';
import {
  AccountLinkedElsewhereError,
  AccountNotLinkedError,
  InstallationInOtherWorkspaceError,
  InstallationNotYoursError,
} from '#src/connections/errors.ts';
import type { InstallRequestRepository } from '#src/connections/repositories/install-requests/install-request-repository.ts';
import type { ConnectionAccess } from '#src/connections/services/connection-access/connection-access.ts';
import type { ConnectPaths } from '#src/connections/services/connect-paths/connect-paths.ts';
import { ConnectReturn } from '#src/connections/services/connect-return/connect-return.ts';
import type {
  ConnectState,
  ConnectStatePayload,
} from '#src/connections/services/connect-state/connect-state.ts';
import type { OwnedConnections } from '#src/connections/services/owned-connections/owned-connections.ts';
import { SignedInPerson } from '#src/auth/services/signed-in-person/signed-in-person.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import {
  WorkspacePermissionDeniedError,
  WorkspaceSignInRequiredError,
} from '#src/workspaces/errors.ts';
import type { WorkspaceAuthorization } from '#src/workspaces/services/workspace-authorization/workspace-authorization.ts';

/**
 * A provider's connect flow under `/integrations/<provider>`:
 * - `GET /connect`: the install and authorize URLs for the web's “Connect” button, the linked account and the active workspace's owned connections. Needs `connections:manage`.
 * - `GET /setup`: the provider's install callback (`installation_id`, and `setup_action` of install, update or request). The provider doesn't say which account a request was for, so one is recorded only when the state names the account, as an install link Dash made for an organisation does. A request from the provider's own picker isn't recorded; the account shows up once an owner installs. A request whose state has expired isn't recorded either, and the person hears so.
 * - `GET /callback`: the OAuth callback, which links the account and finishes an install that was waiting for it.
 *
 * The flow belongs to the workspace it was started in: its state names it, and both callbacks record there whichever workspace the session has since switched to, once the person still holds `connections:manage` in it. An install that reaches `/setup` with no state, as from the provider's own picker or settings page, goes to the active workspace; one with a state that can't be read is not recorded.
 *
 * Both callbacks end with a redirect to the web app's `returnTo` path, carrying `connect=<outcome>` and, on failure, `reason`.
 */
export class ConnectRoutes {
  private readonly connections: OwnedConnections;
  private readonly flow: ConnectFlow;
  private readonly person: SignedInPerson;
  private readonly access: ConnectionAccess;
  private readonly authorization: WorkspaceAuthorization;
  private readonly state: ConnectState;
  private readonly paths: ConnectPaths;
  private readonly back: ConnectReturn;
  private readonly listeners: readonly ConnectListener[];
  private readonly requests: InstallRequestRepository;

  constructor(props: {
    connections: OwnedConnections;
    flow: ConnectFlow;
    identity: Pick<Identity, 'session'>;
    access: ConnectionAccess;
    authorization: WorkspaceAuthorization;
    state: ConnectState;
    paths: ConnectPaths;
    webOrigin: string;
    listeners: readonly ConnectListener[];
    requests: InstallRequestRepository;
  }) {
    this.connections = props.connections;
    this.flow = props.flow;
    this.person = new SignedInPerson({ identity: props.identity });
    this.access = props.access;
    this.authorization = props.authorization;
    this.state = props.state;
    this.paths = props.paths;
    this.back = new ConnectReturn({
      provider: props.connections.provider,
      webOrigin: props.webOrigin,
      defaultReturnTo: props.paths.defaultReturnTo,
    });
    this.listeners = props.listeners;
    this.requests = props.requests;
  }

  register(app: ZodFastifyInstance): void {
    app.get(
      `${this.paths.prefix}/connect`,
      {
        schema: {
          querystring: connectQuerySchema,
          response: { 200: connectStatusSchema },
        },
      },
      async (request) => {
        const { userId, workspaceId } = await this.access.manager(request);
        const returnTo = request.query.returnTo ?? this.paths.defaultReturnTo;
        const base = {
          userId,
          workspaceId,
          provider: this.connections.provider,
          returnTo,
        };
        return {
          installUrl: this.flow.installUrl({ state: this.state.issue(base) }),
          authorizeUrl: this.flow.authorizeUrl({
            state: this.state.issue(base),
            redirectUrl: this.paths.callbackUrl,
          }),
          account: await this.connections.linkedAccount({ userId }),
          connections: await this.connections.list({ workspaceId }),
        };
      },
    );

    app.get(
      `${this.paths.prefix}/setup`,
      { schema: { querystring: setupQuerySchema } },
      async (request, reply) => this.setup({ request, reply }),
    );

    app.get(
      `${this.paths.prefix}/callback`,
      { schema: { querystring: callbackQuerySchema } },
      async (request, reply) => this.callback({ request, reply }),
    );
  }

  private async setup(props: {
    request: FastifyRequest<{ Querystring: z.output<typeof setupQuerySchema> }>;
    reply: FastifyReply;
  }): Promise<FastifyReply> {
    const { request, reply } = props;
    const query = request.query;
    const userId = await this.person.of(request);
    if (userId === null) {
      return this.finish({ reply, outcome: 'error', reason: 'signed-out' });
    }
    const state = this.state.read({
      token: query.state,
      userId,
      provider: this.connections.provider,
    });
    if (query.state !== undefined && state === null) {
      return this.unreadable({ reply, query });
    }
    const returnTo = state?.returnTo ?? this.paths.defaultReturnTo;
    const workspaceId = await this.managedWorkspace({
      request,
      workspaceId: state?.workspaceId,
    });
    if (workspaceId === null) {
      return this.finish({
        reply,
        returnTo,
        outcome: 'error',
        reason: 'not-allowed',
      });
    }

    if (query.setupAction === 'request') {
      return state === null
        ? this.finish({ reply, outcome: 'requested' })
        : this.request({ reply, userId, state });
    }
    if (query.installationId === undefined) {
      return this.finish({
        reply,
        returnTo,
        outcome: 'error',
        reason: 'provider',
      });
    }
    return this.install({
      request,
      reply,
      userId,
      workspaceId,
      returnTo,
      installationId: query.installationId,
    });
  }

  /** A state that expired or is invalid names no workspace Dash can trust, and a connection can't be moved between workspaces, so nothing is recorded. */
  private unreadable(props: {
    reply: FastifyReply;
    query: z.output<typeof setupQuerySchema>;
  }): FastifyReply {
    const { reply, query } = props;
    const reason =
      query.setupAction === 'request'
        ? 'request-unrecorded'
        : query.installationId === undefined
          ? 'provider'
          : 'state';
    return this.finish({ reply, outcome: 'error', reason });
  }

  /**
   * The provider has already sent the request to the organisation's owners. Dash records it in
   * the state's workspace when the state names the account.
   */
  private async request(props: {
    reply: FastifyReply;
    userId: string;
    state: ConnectStatePayload;
  }): Promise<FastifyReply> {
    const { reply, userId, state } = props;
    const { workspaceId, returnTo, targetAccountId } = state;
    if (targetAccountId !== undefined) {
      await this.requests.record({
        workspaceId,
        userId,
        provider: this.connections.provider,
        accountExternalId: targetAccountId,
      });
    }
    return this.finish({ reply, returnTo, outcome: 'requested' });
  }

  /** The workspace the person may add a connection to: `workspaceId`, else their active one. Null when they have none there or their role doesn't allow it. */
  private async managedWorkspace(props: {
    request: FastifyRequest;
    workspaceId: string | undefined;
  }): Promise<string | null> {
    try {
      const manager = await this.authorization.require({
        request: props.request,
        permission: 'connections:manage',
        workspaceId: props.workspaceId,
      });
      return manager.workspaceId;
    } catch (error) {
      if (
        error instanceof WorkspacePermissionDeniedError ||
        error instanceof WorkspaceSignInRequiredError
      ) {
        return null;
      }
      throw error;
    }
  }

  private async callback(props: {
    request: FastifyRequest<{
      Querystring: z.output<typeof callbackQuerySchema>;
    }>;
    reply: FastifyReply;
  }): Promise<FastifyReply> {
    const { request, reply } = props;
    const query = request.query;
    const userId = await this.person.of(request);
    if (userId === null) {
      return this.finish({ reply, outcome: 'error', reason: 'signed-out' });
    }
    const state = this.state.read({
      token: query.state,
      userId,
      provider: this.connections.provider,
    });
    if (state === null) {
      return this.finish({ reply, outcome: 'error', reason: 'state' });
    }
    const { returnTo } = state;
    const workspaceId = await this.managedWorkspace({
      request,
      workspaceId: state.workspaceId,
    });
    if (workspaceId === null) {
      return this.finish({
        reply,
        returnTo,
        outcome: 'error',
        reason: 'not-allowed',
      });
    }
    if (query.error !== undefined || query.code === undefined) {
      return this.finish({
        reply,
        returnTo,
        outcome: 'error',
        reason: 'denied',
      });
    }

    try {
      await this.connections.link({
        userId,
        code: query.code,
        redirectUrl: this.paths.callbackUrl,
      });
    } catch (error) {
      return this.fail({ request, reply, returnTo, error });
    }

    const installationId = state.installationId ?? query.installationId;
    if (installationId !== undefined) {
      return this.install({
        request,
        reply,
        userId,
        workspaceId,
        returnTo,
        installationId,
      });
    }
    await this.announce({ request, userId });
    return this.finish({ reply, returnTo, outcome: 'linked' });
  }

  private async install(props: {
    request: FastifyRequest;
    reply: FastifyReply;
    userId: string;
    workspaceId: string;
    returnTo: string;
    installationId: string;
  }): Promise<FastifyReply> {
    const { request, reply, userId, workspaceId, returnTo, installationId } =
      props;
    try {
      await this.connections.recordInstallation({
        userId,
        workspaceId,
        installationId,
      });
    } catch (error) {
      if (error instanceof AccountNotLinkedError) {
        const state = this.state.issue({
          userId,
          workspaceId,
          provider: this.connections.provider,
          returnTo,
          installationId,
        });
        return reply.redirect(
          this.flow.authorizeUrl({
            state,
            redirectUrl: this.paths.callbackUrl,
          }),
        );
      }
      return this.fail({ request, reply, returnTo, error });
    }
    await this.announce({ request, userId });
    return this.finish({ reply, returnTo, outcome: 'installed' });
  }

  /** Each listener's failure is logged and never fails the connect or another listener: the next scheduled read catches up. */
  private async announce(props: {
    request: FastifyRequest;
    userId: string;
  }): Promise<void> {
    for (const listener of this.listeners) {
      try {
        await listener.connected({
          provider: this.connections.provider,
          userId: props.userId,
        });
      } catch (error) {
        props.request.log.error(
          {
            provider: this.connections.provider,
            error:
              error instanceof Error
                ? `${error.name}: ${error.message}`
                : 'unknown',
          },
          'Starting a read after connecting failed',
        );
      }
    }
  }

  /** Logs only the error's name and message: a provider's error object can carry the failed request, secrets included. */
  private fail(props: {
    request: FastifyRequest;
    reply: FastifyReply;
    returnTo: string;
    error: unknown;
  }): FastifyReply {
    const { request, reply, returnTo, error } = props;
    const reason =
      error instanceof InstallationNotYoursError
        ? 'not-yours'
        : error instanceof AccountLinkedElsewhereError
          ? 'linked-elsewhere'
          : error instanceof InstallationInOtherWorkspaceError
            ? 'other-workspace'
            : null;
    if (reason !== null) {
      return this.finish({ reply, returnTo, outcome: 'error', reason });
    }
    request.log.error(
      {
        provider: this.connections.provider,
        error:
          error instanceof Error
            ? `${error.name}: ${error.message}`
            : 'unknown',
      },
      'Connecting a provider account failed',
    );
    return this.finish({
      reply,
      returnTo,
      outcome: 'error',
      reason: 'provider',
    });
  }

  private finish(props: {
    reply: FastifyReply;
    returnTo?: string;
    outcome: ConnectOutcome;
    reason?: ConnectErrorReason;
  }): FastifyReply {
    return props.reply.redirect(this.back.url(props));
  }
}
