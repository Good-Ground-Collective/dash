import type { AuthContext } from 'better-auth';

import type { ServicePrincipal } from '#src/auth/contracts/principal.ts';
import {
  type AgentCaller,
  type ApiKeySummary,
  type CreatedServiceAccount,
  type IssuedApiKey,
  type NewApiKey,
  newApiKeySchema,
  type NewServiceAccount,
  newServiceAccountSchema,
  type ServiceAccount,
  type ServiceAccountChanges,
  serviceAccountChangesSchema,
  type ServiceAccountList,
} from '#src/auth/contracts/service-account.ts';
import type { ApiKeyScope } from '#src/auth/definitions/api-key-scopes/api-key-scopes.ts';
import { keyLifetimeSeconds } from '#src/auth/definitions/key-lifetimes/key-lifetimes.ts';
import {
  ApiKeyNotFoundError,
  ApiKeyRejectedError,
  ApiKeyScopeError,
  ServiceAccountNotFoundError,
} from '#src/auth/errors.ts';
import { ServiceAccountEdits } from '#src/auth/services/service-accounts/service-account-edits.ts';
import { ServiceAccountKinds } from '#src/auth/services/service-accounts/service-account-kinds.ts';
import type { ApiKeys } from '#src/auth/services/api-keys/api-keys.ts';
import {
  StoredKeyedServicePrincipals,
  type KeyedServicePrincipals,
} from '#src/auth/services/keyed-service-principals/keyed-service-principals.ts';
import type { ServicePrincipals } from '#src/auth/services/service-principals/service-principals.ts';

/** A workspace's service accounts and their keys, which any of its members may manage. Another workspace's account or key is reported as not found. A key carries its account's scopes and bench task routes authorize by the caller's principal, so a member who issues a key on a colleague's bench with `bench:tasks` can claim that colleague's tasks queued to it and fetch their run credentials: the agent's Claude token and a GitHub installation token. That holds until tasks are workspace-shared, when this access will be narrowed. */
export interface ServiceAccounts {
  /** The workspace's accounts with their keys, oldest first. */
  list(props: {
    context: AuthContext;
    workspaceId: string;
  }): Promise<ServiceAccountList>;
  /** Creates an account in the workspace, recording `ownerUserId` as its creator, and issues its first key, or neither. */
  create(props: {
    context: AuthContext;
    ownerUserId: string;
    workspaceId: string;
    input: NewServiceAccount;
  }): Promise<CreatedServiceAccount>;
  /** Changes the account's name, description, colour and scopes, and turns a bench into a service when `kind` says so. Its keys follow the new scopes at once. Any other kind change rejects with `ServiceAccountKindChangeError`. */
  update(props: {
    context: AuthContext;
    workspaceId: string;
    input: ServiceAccountChanges;
  }): Promise<ServiceAccount>;
  /** Issues another key to an account, such as to rotate one. It gets the scopes chosen when the account was created, never more. */
  issueKey(props: {
    context: AuthContext;
    workspaceId: string;
    input: NewApiKey;
  }): Promise<IssuedApiKey>;
  /** Deletes the account and every key it holds. */
  revokeAccount(props: {
    context: AuthContext;
    workspaceId: string;
    serviceAccountId: string;
  }): Promise<void>;
  /** Deletes one key. Another workspace's key answers `ApiKeyNotFoundError`, as if it didn't exist. */
  revokeKey(props: {
    context: AuthContext;
    workspaceId: string;
    keyId: string;
  }): Promise<void>;
  /** The caller behind an API key that holds `scope`, or behind any valid key when no scope is asked for. Rejects with `ApiKeyRejectedError` or `ApiKeyScopeError`. */
  authenticate(props: {
    context: AuthContext;
    key: string;
    scope?: ApiKeyScope | undefined;
  }): Promise<AgentCaller>;
}

/** Service accounts are `service` principals with API keys. Revoking deletes, so the next request with the key fails. A key's scopes are its account's, read when the key is used. */
export class OwnedServiceAccounts implements ServiceAccounts {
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

  async authenticate(props: {
    context: AuthContext;
    key: string;
    scope?: ApiKeyScope | undefined;
  }): Promise<AgentCaller> {
    const key = await this.apiKeys.verify(props);
    const principal =
      key === null
        ? null
        : await this.servicePrincipals.find({ id: key.principalId });
    if (key === null || principal === null) {
      throw new ApiKeyRejectedError();
    }
    if (props.scope !== undefined && !principal.scopes.includes(props.scope)) {
      throw new ApiKeyScopeError({ scope: props.scope });
    }

    return {
      principalId: principal.id,
      workspaceId: principal.workspaceId,
      keyId: key.id,
      scopes: principal.scopes,
      hue: principal.hue,
      account: this.callerAccount(principal),
    };
  }

  async list(props: {
    context: AuthContext;
    workspaceId: string;
  }): Promise<ServiceAccountList> {
    const principals = await this.servicePrincipals.listInWorkspace({
      workspaceId: props.workspaceId,
    });
    const keys = await this.apiKeys.listFor({
      context: props.context,
      principalIds: principals.map((principal) => principal.id),
    });
    return {
      serviceAccounts: principals.map((principal) =>
        this.toAccount({ principal, keys: keys.get(principal.id) ?? [] }),
      ),
    };
  }

  async create(props: {
    context: AuthContext;
    ownerUserId: string;
    workspaceId: string;
    input: NewServiceAccount;
  }): Promise<CreatedServiceAccount> {
    const input = newServiceAccountSchema.parse(props.input);
    const { principal, apiKey } = await this.keyedPrincipals.create({
      context: props.context,
      principal: {
        name: input.name,
        ownerUserId: props.ownerUserId,
        workspaceId: props.workspaceId,
        description: input.description,
        hue: input.hue,
        scopes: input.scopes,
        benchId: input.kind === 'bench' ? input.benchId : undefined,
        agentName: input.kind === 'agent' ? input.agentName : undefined,
      },
      lifetimeSeconds: keyLifetimeSeconds[input.kind],
    });
    return {
      serviceAccount: this.toAccount({ principal, keys: [apiKey.key] }),
      apiKey,
    };
  }

  async update(props: {
    context: AuthContext;
    workspaceId: string;
    input: ServiceAccountChanges;
  }): Promise<ServiceAccount> {
    const input = serviceAccountChangesSchema.parse(props.input);
    const principal = await this.accountIn({
      workspaceId: props.workspaceId,
      serviceAccountId: input.serviceAccountId,
    });
    const change = ServiceAccountEdits.apply({ principal, input });

    const updated = await this.servicePrincipals.update({
      id: principal.id,
      change,
    });
    if (updated === null) {
      throw new ServiceAccountNotFoundError();
    }

    await this.apiKeys.replaceScopesFor({
      context: props.context,
      principalId: updated.id,
      scopes: change.scopes,
    });
    const keys = await this.apiKeys.listFor({
      context: props.context,
      principalIds: [updated.id],
    });
    return this.toAccount({
      principal: updated,
      keys: keys.get(updated.id) ?? [],
    });
  }

  async issueKey(props: {
    context: AuthContext;
    workspaceId: string;
    input: NewApiKey;
  }): Promise<IssuedApiKey> {
    const input = newApiKeySchema.parse(props.input);
    const principal = await this.accountIn({
      workspaceId: props.workspaceId,
      serviceAccountId: input.serviceAccountId,
    });
    return this.apiKeys.issue({
      context: props.context,
      principalId: principal.id,
      scopes: principal.scopes,
      lifetimeSeconds: keyLifetimeSeconds[ServiceAccountKinds.of(principal)],
    });
  }

  /** Keys go first, so a failure part-way still leaves the account unable to authenticate. */
  async revokeAccount(props: {
    context: AuthContext;
    workspaceId: string;
    serviceAccountId: string;
  }): Promise<void> {
    const principal = await this.accountIn(props);
    await this.apiKeys.revokeAllFor({
      context: props.context,
      principalId: principal.id,
    });
    await this.servicePrincipals.remove({ id: principal.id });
  }

  async revokeKey(props: {
    context: AuthContext;
    workspaceId: string;
    keyId: string;
  }): Promise<void> {
    const principalId = await this.apiKeys.ownerOf(props);
    const principal =
      principalId === null
        ? null
        : await this.servicePrincipals.find({ id: principalId });
    if (principal === null || principal.workspaceId !== props.workspaceId) {
      throw new ApiKeyNotFoundError();
    }
    await this.apiKeys.revoke(props);
  }

  private callerAccount(principal: ServicePrincipal): AgentCaller['account'] {
    if (principal.agentName !== null) {
      return { kind: 'agent', agentName: principal.agentName };
    }
    if (principal.benchId !== null) {
      return { kind: 'bench', benchId: principal.benchId };
    }
    return { kind: 'service' };
  }

  private async accountIn(props: {
    workspaceId: string;
    serviceAccountId: string;
  }): Promise<ServicePrincipal> {
    const principal = await this.servicePrincipals.find({
      id: props.serviceAccountId,
    });
    if (principal === null || principal.workspaceId !== props.workspaceId) {
      throw new ServiceAccountNotFoundError();
    }
    return principal;
  }

  private toAccount(props: {
    principal: ServicePrincipal;
    keys: ApiKeySummary[];
  }): ServiceAccount {
    const { principal } = props;
    return {
      id: principal.id,
      kind: ServiceAccountKinds.of(principal),
      name: principal.name,
      benchId: principal.benchId,
      agentName: principal.agentName,
      description: principal.description,
      hue: principal.hue,
      scopes: principal.scopes,
      createdAt: principal.createdAt,
      keys: props.keys,
    };
  }
}
