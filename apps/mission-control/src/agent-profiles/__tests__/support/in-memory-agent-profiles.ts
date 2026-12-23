import type {
  AgentProfileChanges,
  NewAgentProfile,
} from '#src/agent-profiles/contracts/agent-profiles.ts';
import { AgentProfileNameTakenError } from '#src/agent-profiles/errors.ts';
import type {
  AgentProfile,
  AgentProfileKey,
  AgentProfileRepository,
} from '#src/agent-profiles/repositories/agent-profiles/agent-profile-repository.ts';

/** Agent profiles held in memory, unique per owner by name whatever its letter case, as the database keeps them. */
export class InMemoryAgentProfiles implements AgentProfileRepository {
  private readonly rows: AgentProfile[] = [];

  async list(props: {
    ownerUserId: string;
    includeArchived: boolean;
  }): Promise<AgentProfile[]> {
    return this.rows
      .filter(
        (row) =>
          row.ownerUserId === props.ownerUserId &&
          (props.includeArchived || row.archivedAt === null),
      )
      .map((row) => structuredClone(row));
  }

  async get(key: AgentProfileKey): Promise<AgentProfile | null> {
    const row = this.row(key);
    return row === undefined ? null : structuredClone(row);
  }

  async listNames(props: {
    ownerUserId: string;
    ids: readonly string[];
  }): Promise<Pick<AgentProfile, 'id' | 'name'>[]> {
    return this.rows
      .filter(
        (row) =>
          row.ownerUserId === props.ownerUserId && props.ids.includes(row.id),
      )
      .map(({ id, name }) => ({ id, name }));
  }

  async create(
    props: NewAgentProfile & { ownerUserId: string },
  ): Promise<AgentProfile> {
    if (
      this.nameTaken({
        ownerUserId: props.ownerUserId,
        profileName: props.name,
      })
    ) {
      throw new AgentProfileNameTakenError({ profileName: props.name });
    }
    const now = new Date();
    const row: AgentProfile = {
      ...structuredClone(props),
      id: crypto.randomUUID(),
      archivedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    this.rows.push(row);
    return structuredClone(row);
  }

  async update(
    props: AgentProfileKey & { changes: AgentProfileChanges },
  ): Promise<AgentProfile | null> {
    const row = this.row(props);
    if (row === undefined) {
      return null;
    }
    const { name, persona, personaEnabled, plugins } = props.changes;
    if (
      name !== undefined &&
      this.nameTaken({
        ownerUserId: row.ownerUserId,
        profileName: name,
        exceptId: row.id,
      })
    ) {
      throw new AgentProfileNameTakenError({ profileName: name });
    }

    row.name = name ?? row.name;
    row.persona = persona ?? row.persona;
    row.personaEnabled = personaEnabled ?? row.personaEnabled;
    row.plugins = [...(plugins ?? row.plugins)];
    row.updatedAt = new Date();
    return structuredClone(row);
  }

  async setArchived(
    props: AgentProfileKey & { archived: boolean },
  ): Promise<AgentProfile | null> {
    const row = this.row(props);
    if (row === undefined) {
      return null;
    }
    row.archivedAt = props.archived ? (row.archivedAt ?? new Date()) : null;
    row.updatedAt = new Date();
    return structuredClone(row);
  }

  private row(key: AgentProfileKey): AgentProfile | undefined {
    return this.rows.find(
      (row) => row.id === key.id && row.ownerUserId === key.ownerUserId,
    );
  }

  private nameTaken(props: {
    ownerUserId: string;
    profileName: string;
    exceptId?: string;
  }): boolean {
    return this.rows.some(
      (row) =>
        row.ownerUserId === props.ownerUserId &&
        row.id !== props.exceptId &&
        row.name.toLowerCase() === props.profileName.toLowerCase(),
    );
  }
}
