import { z } from 'zod';

import type {
  AgentProfileChanges,
  NewAgentProfile,
} from '#src/agent-profiles/contracts/agent-profiles.ts';
import { AgentProfileNotFoundError } from '#src/agent-profiles/errors.ts';
import type {
  AgentProfile,
  AgentProfileKey,
  AgentProfileRepository,
} from '#src/agent-profiles/repositories/agent-profiles/agent-profile-repository.ts';
import type { AgentProfileUpdates } from '#src/agent-profiles/services/agent-profile-updates/agent-profile-updates.ts';

const storedOwnedAgentProfilesPropsSchema = z.object({
  profiles: z.custom<AgentProfileRepository>(),
  updates: z.custom<AgentProfileUpdates>(),
});

/** A person's agent profiles, as that person manages them. Every change is announced to them. A profile that is unknown or another person's throws `AgentProfileNotFoundError`, so ids can't be probed. */
export interface OwnedAgentProfiles {
  list(props: {
    ownerUserId: string;
    includeArchived: boolean;
  }): Promise<AgentProfile[]>;
  create(
    props: NewAgentProfile & { ownerUserId: string },
  ): Promise<AgentProfile>;
  update(
    props: AgentProfileKey & { changes: AgentProfileChanges },
  ): Promise<AgentProfile>;
  setArchived(
    props: AgentProfileKey & { archived: boolean },
  ): Promise<AgentProfile>;
}

export class StoredOwnedAgentProfiles implements OwnedAgentProfiles {
  private readonly profiles: AgentProfileRepository;
  private readonly updates: AgentProfileUpdates;

  constructor(props: z.input<typeof storedOwnedAgentProfilesPropsSchema>) {
    const parsed = storedOwnedAgentProfilesPropsSchema.parse(props);
    this.profiles = parsed.profiles;
    this.updates = parsed.updates;
  }

  async list(props: {
    ownerUserId: string;
    includeArchived: boolean;
  }): Promise<AgentProfile[]> {
    return this.profiles.list(props);
  }

  async create(
    props: NewAgentProfile & { ownerUserId: string },
  ): Promise<AgentProfile> {
    return this.announced(await this.profiles.create(props));
  }

  async update(
    props: AgentProfileKey & { changes: AgentProfileChanges },
  ): Promise<AgentProfile> {
    const updated = await this.profiles.update(props);
    if (updated === null) {
      throw new AgentProfileNotFoundError({ agentProfileId: props.id });
    }
    return this.announced(updated);
  }

  async setArchived(
    props: AgentProfileKey & { archived: boolean },
  ): Promise<AgentProfile> {
    const updated = await this.profiles.setArchived(props);
    if (updated === null) {
      throw new AgentProfileNotFoundError({ agentProfileId: props.id });
    }
    return this.announced(updated);
  }

  private announced(profile: AgentProfile): AgentProfile {
    this.updates.announce({
      userId: profile.ownerUserId,
      agentProfileId: profile.id,
    });
    return profile;
  }
}
