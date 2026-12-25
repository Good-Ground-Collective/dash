import {
  type NewServicePrincipal,
  newServicePrincipalSchema,
  serviceEmailDomain,
  type ServicePrincipal,
} from '#src/auth/contracts/principal.ts';
import type { ApiKeyScope } from '#src/auth/definitions/api-key-scopes/api-key-scopes.ts';
import { characterHues } from '#src/auth/definitions/character-hues/character-hues.ts';
import { ServicePrincipalOwnerError } from '#src/auth/errors.ts';
import type {
  ServicePrincipalChange,
  ServicePrincipalRepository,
} from '#src/auth/repositories/service-principals/service-principal-repository.ts';

export interface ServicePrincipals {
  /** Creates a `service` principal in a workspace, recording the person who created it, with a synthetic `svc-<id>@service.invalid` email. */
  create(props: NewServicePrincipal): Promise<ServicePrincipal>;
  /** `null` for an unknown id and for a person's id alike. */
  find(props: { id: string }): Promise<ServicePrincipal | null>;
  /** The workspace's bench account for this bench id, whoever created it, or `null`. */
  findByBench(props: {
    workspaceId: string;
    benchId: string;
  }): Promise<ServicePrincipal | null>;
  /** The workspace's service principals, oldest first. */
  listInWorkspace(props: { workspaceId: string }): Promise<ServicePrincipal[]>;
  /** Replaces the account's name, description, colour, scopes and bench id together, or none of them. `null` when it didn't exist. */
  update(props: {
    id: string;
    change: ServicePrincipalChange;
  }): Promise<ServicePrincipal | null>;
  /** Replaces what the principal's keys may do. `false` when it didn't exist. */
  updateScopes(props: {
    id: string;
    scopes: readonly ApiKeyScope[];
  }): Promise<boolean>;
  /** Deletes a service principal with its profile and keys. `false` when it didn't exist. */
  remove(props: { id: string }): Promise<boolean>;
}

export class StoredServicePrincipals implements ServicePrincipals {
  private readonly repository: ServicePrincipalRepository;

  constructor(props: { repository: ServicePrincipalRepository }) {
    this.repository = props.repository;
  }

  async create(props: NewServicePrincipal): Promise<ServicePrincipal> {
    const input = newServicePrincipalSchema.parse(props);
    const ownerKind = await this.repository.findKind({ id: input.ownerUserId });
    if (ownerKind !== 'user') {
      throw new ServicePrincipalOwnerError({ ownerUserId: input.ownerUserId });
    }

    const id = crypto.randomUUID();
    return this.repository.create({
      id,
      email: `svc-${id}@${serviceEmailDomain}`,
      name: input.name,
      ownerUserId: input.ownerUserId,
      workspaceId: input.workspaceId,
      benchId: input.benchId ?? null,
      agentName: input.agentName ?? null,
      description: input.description,
      hue:
        input.hue ??
        characterHues.forIdentifier(
          input.benchId ?? input.agentName ?? input.name,
        ),
      scopes: input.scopes,
    });
  }

  async find(props: { id: string }): Promise<ServicePrincipal | null> {
    return this.repository.find(props);
  }

  async findByBench(props: {
    workspaceId: string;
    benchId: string;
  }): Promise<ServicePrincipal | null> {
    return this.repository.findByBench(props);
  }

  async listInWorkspace(props: {
    workspaceId: string;
  }): Promise<ServicePrincipal[]> {
    return this.repository.listInWorkspace(props);
  }

  async update(props: {
    id: string;
    change: ServicePrincipalChange;
  }): Promise<ServicePrincipal | null> {
    return this.repository.update(props);
  }

  async updateScopes(props: {
    id: string;
    scopes: readonly ApiKeyScope[];
  }): Promise<boolean> {
    return this.repository.updateScopes(props);
  }

  async remove(props: { id: string }): Promise<boolean> {
    return this.repository.remove(props);
  }
}
