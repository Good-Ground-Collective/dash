import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import type { FastifyRequest, LightMyRequestResponse } from 'fastify';

import type { AgentCaller } from '#src/auth/contracts/service-account.ts';
import { ApiKeyMissingError } from '#src/auth/errors.ts';
import type {
  AgentAuthentication,
  AgentRequestHook,
} from '#src/auth/exposures/api-key-authentication/api-key-authentication.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { HttpServer } from '#src/platform/exposures/http/http-server.ts';
import { PresenceModule } from '#src/presence/module.ts';

class KnownKeys {
  static of(props: {
    secret: string;
    principalId: string;
    account: AgentCaller['account'];
  }): AgentCaller {
    return {
      workspaceId: foundingWorkspaceId,
      principalId: props.principalId,
      keyId: props.secret,
      scopes: ['heartbeat:write'],
      hue: 'neutral',
      account: props.account,
    };
  }
}

/** A bench's key and an agent's key. */
export const studioMacKey = KnownKeys.of({
  secret: 'key-studio-mac',
  principalId: '00000000-0000-4000-8000-000000000101',
  account: { kind: 'bench', benchId: 'studio-mac' },
});
export const reviewerKey = KnownKeys.of({
  secret: 'key-ci-reviewer',
  principalId: '00000000-0000-4000-8000-000000000102',
  account: { kind: 'agent', agentName: 'ci-reviewer' },
});

const knownKeys = [studioMacKey, reviewerKey];

class KnownKeyAuthentication implements AgentAuthentication {
  private readonly admitted = new WeakMap<FastifyRequest, AgentCaller>();

  require(): AgentRequestHook {
    return async (request) => {
      const secret = /^Bearer (?<key>\S+)$/u.exec(
        request.headers.authorization ?? '',
      )?.groups?.['key'];
      const known = knownKeys.find((key) => key.keyId === secret);
      if (known === undefined) {
        throw new ApiKeyMissingError();
      }
      this.admitted.set(request, known);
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

/** The away check over HTTP. */
export class PresenceHarness {
  private app: ZodFastifyInstance | undefined;

  async start(): Promise<ZodFastifyInstance> {
    this.app ??= await new HttpServer({
      config: { corsOrigins: [], environment: 'test', logLevel: 'silent' },
      modules: [
        new PresenceModule({ authentication: new KnownKeyAuthentication() }),
      ],
    }).build();
    return this.app;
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
    body: { away?: boolean };
  }): Promise<LightMyRequestResponse> {
    return (await this.start()).inject({
      method: 'PUT',
      url: `/api/agents/${props.reporterName}/presence`,
      headers: {
        authorization: `Bearer ${props.secret}`,
        'content-type': 'application/json',
      },
      payload: JSON.stringify(props.body),
    });
  }

  async stop(): Promise<void> {
    await this.app?.close();
  }
}
