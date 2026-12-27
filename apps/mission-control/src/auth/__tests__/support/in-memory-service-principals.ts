import type {
  PrincipalKind,
  ServicePrincipal,
} from '#src/auth/contracts/principal.ts';
import type { ApiKeyScope } from '#src/auth/definitions/api-key-scopes/api-key-scopes.ts';
import { ServiceAccountTakenError } from '#src/auth/errors.ts';
import type {
  ServicePrincipalChange,
  ServicePrincipalRecord,
  ServicePrincipalRepository,
} from '#src/auth/repositories/service-principals/service-principal-repository.ts';

/** A `user` row in Better Auth's memory adapter, as far as this fake reads and writes it. */
export interface MemoryUserRow {
  id: string;
  kind?: string;
  name?: string | null;
  email?: string;
  emailVerified?: boolean;
  image?: string | null;
  createdAt?: Date;
  updatedAt?: Date;
}

/**
 * Service principals in memory. Given Better Auth's memory `user` table, it reads people from it
 * and writes service principals into it, as the Drizzle repository does with Postgres. The bench
 * and agent uniqueness Postgres enforces in each workspace is enforced here too.
 */
export class InMemoryServicePrincipalRepository implements ServicePrincipalRepository {
  readonly principals = new Map<string, ServicePrincipal>();
  private readonly users: MemoryUserRow[];

  constructor(props: { users?: MemoryUserRow[] } = {}) {
    this.users = props.users ?? [];
  }

  /** Adds a principal of `kind` straight to the user table. */
  addPrincipal(props: { id: string; kind: PrincipalKind }): void {
    this.users.push({ id: props.id, kind: props.kind });
  }

  async create(record: ServicePrincipalRecord): Promise<ServicePrincipal> {
    const taken = [...this.principals.values()].some(
      (principal) =>
        principal.workspaceId === record.workspaceId &&
        ((record.benchId !== null && principal.benchId === record.benchId) ||
          (record.agentName !== null &&
            principal.agentName === record.agentName)),
    );
    if (taken) {
      throw new ServiceAccountTakenError({
        identifier: record.benchId ?? record.agentName ?? record.name,
      });
    }

    const createdAt = new Date();
    const principal = {
      ...record,
      personal: false,
      createdAt: createdAt.toISOString(),
    };
    this.principals.set(record.id, principal);
    this.users.push({
      id: record.id,
      kind: 'service',
      name: record.name,
      email: record.email,
      emailVerified: false,
      image: null,
      createdAt,
      updatedAt: createdAt,
    });
    return principal;
  }

  async findKind(props: { id: string }): Promise<PrincipalKind | null> {
    const row = this.users.find((user) => user.id === props.id);
    if (row === undefined) {
      return null;
    }
    return row.kind === 'service' ? 'service' : 'user';
  }

  async find(props: { id: string }): Promise<ServicePrincipal | null> {
    return this.principals.get(props.id) ?? null;
  }

  async findByBench(props: {
    workspaceId: string;
    benchId: string;
  }): Promise<ServicePrincipal | null> {
    const inWorkspace = await this.listInWorkspace(props);
    return (
      inWorkspace.find((principal) => principal.benchId === props.benchId) ??
      null
    );
  }

  async update(props: {
    id: string;
    change: ServicePrincipalChange;
  }): Promise<ServicePrincipal | null> {
    const principal = this.principals.get(props.id);
    if (principal === undefined) {
      return null;
    }

    const changed = { ...principal, ...props.change };
    this.principals.set(props.id, changed);
    const user = this.users.find((row) => row.id === props.id);
    if (user !== undefined) {
      user.name = props.change.name;
    }
    return changed;
  }

  async updateScopes(props: {
    id: string;
    scopes: readonly ApiKeyScope[];
  }): Promise<boolean> {
    const principal = this.principals.get(props.id);
    if (principal === undefined) {
      return false;
    }
    this.principals.set(props.id, { ...principal, scopes: [...props.scopes] });
    return true;
  }

  async listInWorkspace(props: {
    workspaceId: string;
  }): Promise<ServicePrincipal[]> {
    return [...this.principals.values()].filter(
      (principal) => principal.workspaceId === props.workspaceId,
    );
  }

  async remove(props: { id: string }): Promise<boolean> {
    const index = this.users.findIndex((user) => user.id === props.id);
    if (index !== -1) {
      this.users.splice(index, 1);
    }
    return this.principals.delete(props.id);
  }
}
