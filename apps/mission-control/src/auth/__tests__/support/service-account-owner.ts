import type { FastifyRequest } from 'fastify';

import { ServiceAccountHarness } from '#src/auth/__tests__/support/service-account-harness.ts';
import {
  type CreatedServiceAccount,
  type NewServiceAccount,
  type ServiceAccountChanges,
  serviceAccountSchema,
} from '#src/auth/contracts/service-account.ts';
import {
  type ApiKeyScope,
  selectableApiKeyScopeSchema,
} from '#src/auth/definitions/api-key-scopes/api-key-scopes.ts';
import { ApiKeyAuthentication } from '#src/auth/exposures/api-key-authentication/api-key-authentication.ts';

export const studioBench: NewServiceAccount = {
  kind: 'bench',
  name: 'Studio Mac',
  benchId: 'studio-mac',
  description: 'The desk machine',
  scopes: ['heartbeat:write', 'telemetry:write'],
};

export const artifactOrigin: NewServiceAccount = {
  kind: 'service',
  name: 'Artifact origin',
  description: 'Serves artifacts',
  scopes: ['artifact:serve'],
};

export const ciAgent: NewServiceAccount = {
  kind: 'agent',
  name: 'CI reviewer',
  agentName: 'ci-reviewer',
  description: 'Runs in GitHub Actions',
  scopes: ['heartbeat:write'],
};

/** An owner signed in to the harness, editing accounts the way the Settings page does. */
export class ServiceAccountOwner {
  readonly harness = new ServiceAccountHarness();
  cookie = '';

  async create(account: NewServiceAccount): Promise<CreatedServiceAccount> {
    return this.harness.createAccount({ cookie: this.cookie, account });
  }

  async edit(props: {
    created: CreatedServiceAccount;
    changes: Partial<Omit<ServiceAccountChanges, 'serviceAccountId'>>;
  }): Promise<Response> {
    const { serviceAccount } = props.created;
    return this.harness.updateAccount({
      cookie: this.cookie,
      changes: {
        serviceAccountId: serviceAccount.id,
        name: serviceAccount.name,
        description: serviceAccount.description,
        scopes: selectableApiKeyScopeSchema.options.filter((scope) =>
          serviceAccount.scopes.includes(scope),
        ),
        ...props.changes,
      },
    });
  }

  async authenticate(props: { secret: string; scope?: ApiKeyScope }) {
    return this.harness.auth.serviceAccounts.authenticate({
      context: await this.harness.auth.identity.auth.$context,
      key: props.secret,
      scope: props.scope,
    });
  }

  async accountIn(response: Response) {
    return serviceAccountSchema.parse(await response.json());
  }

  authentication(): ApiKeyAuthentication {
    return new ApiKeyAuthentication({
      identity: this.harness.auth.identity,
      serviceAccounts: this.harness.auth.serviceAccounts,
    });
  }

  static async signedIn(): Promise<ServiceAccountOwner> {
    const owner = new ServiceAccountOwner();
    owner.cookie = await owner.harness.signIn();
    return owner;
  }

  static requestWith(secret: string): FastifyRequest {
    // SAFETY: the hooks read only `headers`, which this object supplies.
    return { headers: { authorization: `Bearer ${secret}` } } as FastifyRequest;
  }
}
