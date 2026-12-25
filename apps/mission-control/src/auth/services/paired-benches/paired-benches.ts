import type { AuthContext } from 'better-auth';

import type { PairedBenchAccount } from '#src/auth/contracts/bench-pairing.ts';
import type { ServicePrincipal } from '#src/auth/contracts/principal.ts';
import { apiKeyScopes } from '#src/auth/definitions/api-key-scopes/api-key-scopes.ts';
import { keyLifetimeSeconds } from '#src/auth/definitions/key-lifetimes/key-lifetimes.ts';
import { ServiceAccountTakenError } from '#src/auth/errors.ts';
import type { ApiKeys } from '#src/auth/services/api-keys/api-keys.ts';
import {
  StoredKeyedServicePrincipals,
  type KeyedServicePrincipals,
} from '#src/auth/services/keyed-service-principals/keyed-service-principals.ts';
import type { ServicePrincipals } from '#src/auth/services/service-principals/service-principals.ts';

/** The bench accounts that pairing creates and renews, one per bench id in each workspace. */
export interface PairedBenches {
  /** Rejects with `ServiceAccountTakenError` when the workspace has an account another person created for the bench id, so approval can refuse before the bench collects a key. */
  assertPairable(props: {
    ownerUserId: string;
    workspaceId: string;
    benchId: string;
  }): Promise<void>;
  /** Pairs a bench into a workspace for a person. A bench the workspace already has from them has its keys revoked and its scopes reset to what this pairing grants; otherwise it gets a new account there. Either way it ends up with one new key. An account with the same bench id in another workspace is left alone. Rejects with `ServiceAccountTakenError` as `assertPairable` does. */
  pair(props: {
    context: AuthContext;
    ownerUserId: string;
    workspaceId: string;
    benchId: string;
    harnessUpdate: boolean;
    tasks: boolean;
  }): Promise<PairedBenchAccount>;
}

/** The old keys go before the new one is issued, so a failure part-way leaves the bench unable to authenticate until it pairs again, never with two keys. */
export class ServiceAccountPairedBenches implements PairedBenches {
  private readonly servicePrincipals: ServicePrincipals;
  private readonly apiKeys: ApiKeys;
  private readonly keyedPrincipals: KeyedServicePrincipals;

  constructor(props: {
    servicePrincipals: ServicePrincipals;
    apiKeys: ApiKeys;
  }) {
    this.servicePrincipals = props.servicePrincipals;
    this.apiKeys = props.apiKeys;
    this.keyedPrincipals = new StoredKeyedServicePrincipals(props);
  }

  async assertPairable(props: {
    ownerUserId: string;
    workspaceId: string;
    benchId: string;
  }): Promise<void> {
    await this.ownedAccount(props);
  }

  async pair(props: {
    context: AuthContext;
    ownerUserId: string;
    workspaceId: string;
    benchId: string;
    harnessUpdate: boolean;
    tasks: boolean;
  }): Promise<PairedBenchAccount> {
    const scopes = apiKeyScopes.forPairedBench(props);
    const existing = await this.ownedAccount(props);

    if (existing === null) {
      const { apiKey } = await this.keyedPrincipals.create({
        context: props.context,
        principal: {
          name: props.benchId,
          ownerUserId: props.ownerUserId,
          workspaceId: props.workspaceId,
          benchId: props.benchId,
          description: 'Paired with a device code',
          scopes,
        },
        lifetimeSeconds: keyLifetimeSeconds.bench,
      });
      return { apiKey, scopes, rotated: false };
    }

    await this.servicePrincipals.updateScopes({ id: existing.id, scopes });
    await this.apiKeys.revokeAllFor({
      context: props.context,
      principalId: existing.id,
    });
    const apiKey = await this.apiKeys.issue({
      context: props.context,
      principalId: existing.id,
      scopes,
      lifetimeSeconds: keyLifetimeSeconds.bench,
    });
    return { apiKey, scopes, rotated: true };
  }

  /** The workspace's account for the bench when the person created it, `null` when it doesn't exist yet. */
  private async ownedAccount(props: {
    ownerUserId: string;
    workspaceId: string;
    benchId: string;
  }): Promise<ServicePrincipal | null> {
    const account = await this.servicePrincipals.findByBench({
      workspaceId: props.workspaceId,
      benchId: props.benchId,
    });
    if (account !== null && account.ownerUserId !== props.ownerUserId) {
      throw new ServiceAccountTakenError({ identifier: props.benchId });
    }
    return account;
  }
}
