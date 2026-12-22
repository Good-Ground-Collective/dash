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
    archived: boolean;
  }): Promise<AgentProfile[]> {
    return this.rows
      .filter(
        (row) =>
          row.ownerUserId === props.ownerUserId &&
          (props.archived || row.archivedAt === null),
      )
      .map((row) => structuredClone(row));
  }

  async get(key: AgentProfileKey): Promise<AgentProfile | null> {
    const row = this.row(key);
    return row === undefined ? null : structuredClone(row);
  }

  async create(
    props: NewAgentProfile & { ownerUserId: string },
  ): Promise<AgentProfile> {
    this.refuseTakenName({
      ownerUserId: props.ownerUserId,
      profileName: props.name,
    });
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
    if (name !== undefined) {
      this.refuseTakenName({
        ownerUserId: row.ownerUserId,
        profileName: name,
        exceptId: row.id,
      });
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

  private refuseTakenName(props: {
    ownerUserId: string;
    profileName: string;
    exceptId?: string;
  }): void {
    const taken = this.rows.some(
      (row) =>
        row.ownerUserId === props.ownerUserId &&
        row.id !== props.exceptId &&
        row.name.toLowerCase() === props.profileName.toLowerCase(),
    );
    if (taken) {
      throw new AgentProfileNameTakenError({ profileName: props.profileName });
    }
  }
}
