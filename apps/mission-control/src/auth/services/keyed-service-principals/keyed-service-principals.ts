import type { AuthContext } from 'better-auth';

import type {
  NewServicePrincipal,
  ServicePrincipal,
} from '#src/auth/contracts/principal.ts';
import type { IssuedApiKey } from '#src/auth/contracts/service-account.ts';
import { ServiceAccountNotCreatedError } from '#src/auth/errors.ts';
import type { ApiKeys } from '#src/auth/services/api-keys/api-keys.ts';
import type { ServicePrincipals } from '#src/auth/services/service-principals/service-principals.ts';

/** A service principal never exists without a key: it is born holding its first one. */
export interface KeyedServicePrincipals {
  /** Creates the principal and issues its first key with the principal's scopes, or neither. `null` lifetime never expires. Rejects with `ServiceAccountNotCreatedError` when the key fails and the principal can't be removed again. */
  create(props: {
    context: AuthContext;
    principal: NewServicePrincipal;
    lifetimeSeconds: number | null;
  }): Promise<{ principal: ServicePrincipal; apiKey: IssuedApiKey }>;
}

export class StoredKeyedServicePrincipals implements KeyedServicePrincipals {
  private readonly servicePrincipals: ServicePrincipals;
  private readonly apiKeys: ApiKeys;

  constructor(props: {
    servicePrincipals: ServicePrincipals;
    apiKeys: ApiKeys;
  }) {
    this.servicePrincipals = props.servicePrincipals;
    this.apiKeys = props.apiKeys;
  }

  async create(props: {
    context: AuthContext;
    principal: NewServicePrincipal;
    lifetimeSeconds: number | null;
  }): Promise<{ principal: ServicePrincipal; apiKey: IssuedApiKey }> {
    const principal = await this.servicePrincipals.create(props.principal);

    try {
      const apiKey = await this.apiKeys.issue({
        context: props.context,
        principalId: principal.id,
        scopes: principal.scopes,
        lifetimeSeconds: props.lifetimeSeconds,
      });
      return { principal, apiKey };
    } catch (cause) {
      try {
        await this.servicePrincipals.remove({ id: principal.id });
      } catch (cleanup) {
        throw new ServiceAccountNotCreatedError({ cause, cleanup });
      }
      throw cause;
    }
  }
}
