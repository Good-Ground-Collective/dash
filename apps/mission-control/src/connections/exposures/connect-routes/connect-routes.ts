import type { ConnectFlow } from '@dash/integrations-core';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { ConnectListener } from '#src/connections/contracts/connect-listener.ts';
import {
  callbackQuerySchema,
  type ConnectErrorReason,
  type ConnectOutcome,
  setupQuerySchema,
} from '#src/connections/contracts/connections.ts';
import { AccountNotLinkedError } from '#src/connections/errors.ts';
import type { InstallRequestRepository } from '#src/connections/repositories/install-requests/install-request-repository.ts';
import {
  type ConnectAnnouncements,
  ListenerConnectAnnouncements,
} from '#src/connections/services/connect-announcements/connect-announcements.ts';
import {
  type ConnectFailures,
  LoggedConnectFailures,
} from '#src/connections/services/connect-failures/connect-failures.ts';
import {
  AuthorizedConnectWorkspace,
  type ConnectWorkspace,
} from '#src/connections/services/connect-workspace/connect-workspace.ts';
import type { ConnectPaths } from '#src/connections/services/connect-paths/connect-paths.ts';
import { ConnectReturn } from '#src/connections/services/connect-return/connect-return.ts';
import type {
  ConnectState,
  ConnectStatePayload,
} from '#src/connections/services/connect-state/connect-state.ts';
import type { OwnedConnections } from '#src/connections/services/owned-connections/owned-connections.ts';
import { SignedInPerson } from '#src/auth/services/signed-in-person/signed-in-person.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import type { WorkspaceAuthorization } from '#src/workspaces/services/workspace-authorization/workspace-authorization.ts';

/**
 * The provider's callbacks for a connect flow under `/integrations/<provider>`:
 * - `GET /setup`: the provider's install callback (`installation_id`, and `setup_action` of install, update or request). The provider doesn't say which account a request was for, so one is recorded only when the state names the account, as an install link Dash made for an organisation does. A request from the provider's own picker isn't recorded; the account shows up once an owner installs. A request whose state has expired isn't recorded either, and the person hears so.
 * - `GET /callback`: the OAuth callback, which links the account and finishes an install that was waiting for it.
 *
 * The flow belongs to the workspace it was started in: its state names it, and both callbacks finish there whichever workspace the session has since switched to. Recording an installation or a request needs `connections:manage` in it, checked before anything is stored. A callback that names no installation only links the person's own account, so being a member is enough. An install that reaches `/setup` with no state, as from the provider's own picker or settings page, goes to the active workspace; one with a state that can't be read is not recorded.
 *
 * Both callbacks end with a redirect to the web app's `returnTo` path, carrying `connect=<outcome>` and, on failure, `reason`.
 */
export class ConnectRoutes {
  private readonly connections: OwnedConnections;
  private readonly flow: ConnectFlow;
  private readonly person: SignedInPerson;
  private readonly workspaces: ConnectWorkspace;
  private readonly failures: ConnectFailures;
  private readonly state: ConnectState;
  private readonly paths: ConnectPaths;
  private readonly back: ConnectReturn;
  private readonly announcements: ConnectAnnouncements;
  private readonly requests: InstallRequestRepository;

  constructor(props: {
    connections: OwnedConnections;
    flow: ConnectFlow;
    identity: Pick<Identity, 'session'>;
    workspaces: Pick<WorkspaceRepository, 'membership'>;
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
    this.workspaces = new AuthorizedConnectWorkspace(props);
    this.failures = new LoggedConnectFailures({
      provider: props.connections.provider,
    });
    this.state = props.state;
    this.paths = props.paths;
    this.back = new ConnectReturn({
      provider: props.connections.provider,
      webOrigin: props.webOrigin,
      defaultReturnTo: props.paths.defaultReturnTo,
    });
    this.announcements = new ListenerConnectAnnouncements({
      provider: props.connections.provider,
      listeners: props.listeners,
    });
    this.requests = props.requests;
  }

  register(app: ZodFastifyInstance): void {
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
    const workspaceId = await this.workspaces.workspaceToConnectIn({
      request,
      workspaceId: state?.workspaceId,
    });
    if (workspaceId === null) {
      return this.notAllowed({ reply, returnTo });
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
    const { returnTo, workspaceId } = state;
    const installationId = state.installationId ?? query.installationId;
    const allowed = await this.workspaces.mayAuthorize({
      request,
      workspaceId,
      installationId,
    });
    if (!allowed) {
      return this.notAllowed({ reply, returnTo });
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
    await this.announce(request, { userId, workspaceId });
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
    await this.announce(request, { userId, workspaceId });
    return this.finish({ reply, returnTo, outcome: 'installed' });
  }

  private announce(
    request: FastifyRequest,
    to: Omit<Parameters<ConnectAnnouncements['announce']>[0], 'log'>,
  ): Promise<void> {
    return this.announcements.announce({ ...to, log: request.log });
  }

  private notAllowed(props: {
    reply: FastifyReply;
    returnTo: string;
  }): FastifyReply {
    return this.finish({ ...props, outcome: 'error', reason: 'not-allowed' });
  }

  private fail(props: {
    request: FastifyRequest;
    reply: FastifyReply;
    returnTo: string;
    error: unknown;
  }): FastifyReply {
    const { request, reply, returnTo, error } = props;
    const reason = this.failures.reasonFor({ log: request.log, error });
    return this.finish({ reply, returnTo, outcome: 'error', reason });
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
