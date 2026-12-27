import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import type { FastifyRequest, LightMyRequestResponse } from 'fastify';

import type { ServicePrincipal } from '#src/auth/contracts/principal.ts';
import type { AgentCaller } from '#src/auth/contracts/service-account.ts';
import { ApiKeyMissingError } from '#src/auth/errors.ts';
import type {
  AgentAuthentication,
  AgentRequestHook,
} from '#src/auth/exposures/api-key-authentication/api-key-authentication.ts';
import type { PrincipalSession } from '#src/auth/services/identity/identity.ts';
import type { LiveEvent } from '#src/live/contracts/live-event.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import {
  adaId,
  fixedNow,
  graceId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { HttpServer } from '#src/platform/exposures/http/http-server.ts';
import { InMemoryUserPresence } from '#src/presence/__tests__/support/in-memory-user-presence.ts';
import { PresenceModule } from '#src/presence/module.ts';

export const webOrigin = 'https://dash.example.com';

interface KnownKey {
  secret: string;
  ownerUserId: string;
  caller: AgentCaller;
}

class KnownKeys {
  static of(props: {
    secret: string;
    ownerUserId: string;
    principalId: string;
    account: AgentCaller['account'];
  }): KnownKey {
    return {
      secret: props.secret,
      ownerUserId: props.ownerUserId,
      caller: {
        workspaceId: foundingWorkspaceId,
        principalId: props.principalId,
        keyId: props.secret,
        scopes: ['heartbeat:write'],
        hue: 'neutral',
        account: props.account,
      },
    };
  }
}

/** Ada's bench, Ada's agent and Grace's bench. */
export const studioMacKey = KnownKeys.of({
  secret: 'key-studio-mac',
  ownerUserId: adaId,
  principalId: '00000000-0000-4000-8000-000000000101',
  account: { kind: 'bench', benchId: 'studio-mac' },
});
export const reviewerKey = KnownKeys.of({
  secret: 'key-ci-reviewer',
  ownerUserId: adaId,
  principalId: '00000000-0000-4000-8000-000000000102',
  account: { kind: 'agent', agentName: 'ci-reviewer' },
});
export const graceMacKey = KnownKeys.of({
  secret: 'key-grace-mac',
  ownerUserId: graceId,
  principalId: '00000000-0000-4000-8000-000000000103',
  account: { kind: 'bench', benchId: 'grace-mac' },
});

const knownKeys = [studioMacKey, reviewerKey, graceMacKey];

class KnownKeyAuthentication implements AgentAuthentication {
  private readonly admitted = new WeakMap<FastifyRequest, AgentCaller>();

  require(): AgentRequestHook {
    return async (request) => {
      const secret = /^Bearer (?<key>\S+)$/u.exec(
        request.headers.authorization ?? '',
      )?.groups?.['key'];
      const known = knownKeys.find((key) => key.secret === secret);
      if (known === undefined) {
        throw new ApiKeyMissingError();
      }
      this.admitted.set(request, known.caller);
    };
  }

  requireForAnyAccount(): AgentRequestHook {
    return this.require();
  }

  requireKey(): AgentRequestHook {
    return this.require();
  }

  caller(request: FastifyRequest): AgentCaller {
    const caller = this.admitted.get(request);
    if (caller === undefined) {
      throw new ApiKeyMissingError();
    }
    return caller;
  }
}

class KnownKeyOwners {
  async find(props: { id: string }): Promise<ServicePrincipal | null> {
    const known = knownKeys.find((key) => key.caller.principalId === props.id);
    if (known === undefined) {
      return null;
    }
    return {
      id: props.id,
      email: `svc-${props.id}@service.invalid`,
      name: known.secret,
      ownerUserId: known.ownerUserId,
      workspaceId: foundingWorkspaceId,
      benchId: null,
      agentName: null,
      description: 'A test key',
      hue: 'neutral',
      scopes: ['heartbeat:write'],
      createdAt: fixedNow.toISOString(),
      personal: false,
    };
  }
}

/** Presence over HTTP with in-memory storage, recording every live event it publishes. */
export class PresenceHarness {
  readonly events: LiveEvent[] = [];
  private readonly liveEvents = new InProcessLiveEvents();
  private app: ZodFastifyInstance | undefined;

  constructor() {
    this.liveEvents.subscribe((event) => this.events.push(event));
  }

  async start(): Promise<ZodFastifyInstance> {
    this.app ??= await new HttpServer({
      config: {
        corsOrigins: [webOrigin],
        environment: 'test',
        logLevel: 'silent',
      },
      modules: [
        new PresenceModule({
          presence: new InMemoryUserPresence(),
          liveEvents: this.liveEvents,
          authentication: new KnownKeyAuthentication(),
          principals: new KnownKeyOwners(),
          identity: {
            session: async ({ headers }): Promise<PrincipalSession | null> => {
              const userId = /session=(?<id>[\w-]+)/u.exec(
                headers.get('cookie') ?? '',
              )?.groups?.['id'];
              return userId === undefined
                ? null
                : {
                    principalId: userId,
                    kind: 'user',
                    expiresAt: fixedNow,
                    workspaceId: null,
                  };
            },
          },
        }),
      ],
    }).build();
    return this.app;
  }

  async personReads(props: {
    userId: string | null;
  }): Promise<LightMyRequestResponse> {
    const headers = new Headers();
    if (props.userId !== null) {
      headers.set('cookie', `session=${props.userId}`);
    }
    return (await this.start()).inject({
      method: 'GET',
      url: '/api/people/me/presence',
      headers: Object.fromEntries(headers),
    });
  }

  async personWrites(props: {
    userId: string | null;
    away: boolean;
    origin: string | null;
    contentType: string;
  }): Promise<LightMyRequestResponse> {
    const headers = new Headers({ 'content-type': props.contentType });
    if (props.userId !== null) {
      headers.set('cookie', `session=${props.userId}`);
    }
    if (props.origin !== null) {
      headers.set('origin', props.origin);
    }
    return (await this.start()).inject({
      method: 'PUT',
      url: '/api/people/me/presence',
      headers: Object.fromEntries(headers),
      payload: JSON.stringify({ away: props.away }),
    });
  }

  async keyReads(props: {
    reporterName: string;
    secret: string;
    ifNoneMatch: string | null;
  }): Promise<LightMyRequestResponse> {
    const headers = new Headers({ authorization: `Bearer ${props.secret}` });
    if (props.ifNoneMatch !== null) {
      headers.set('if-none-match', props.ifNoneMatch);
    }
    return (await this.start()).inject({
      method: 'GET',
      url: `/api/agents/${props.reporterName}/presence`,
      headers: Object.fromEntries(headers),
    });
  }

  async keyWrites(props: {
    reporterName: string;
    secret: string;
    away: boolean;
  }): Promise<LightMyRequestResponse> {
    return (await this.start()).inject({
      method: 'PUT',
      url: `/api/agents/${props.reporterName}/presence`,
      headers: {
        authorization: `Bearer ${props.secret}`,
        'content-type': 'application/json',
      },
      payload: JSON.stringify({ away: props.away }),
    });
  }

  async stop(): Promise<void> {
    await this.app?.close();
  }
}
