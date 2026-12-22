import { z } from 'zod';

import type { AgentProfileBenchAssignment } from '#src/agent-profiles/contracts/agent-profile-benches.ts';
import type {
  AgentProfileChanges,
  NewAgentProfile,
} from '#src/agent-profiles/contracts/agent-profiles.ts';
import {
  AgentProfileNotFoundError,
  DefaultBenchRequiredError,
} from '#src/agent-profiles/errors.ts';
import type { AgentProfileBenchRepository } from '#src/agent-profiles/repositories/agent-profile-benches/agent-profile-bench-repository.ts';
import type {
  AgentProfile,
  AgentProfileKey,
  AgentProfileRepository,
} from '#src/agent-profiles/repositories/agent-profiles/agent-profile-repository.ts';
import type { AgentProfileUpdates } from '#src/agent-profiles/services/agent-profile-updates/agent-profile-updates.ts';
import type { OwnedAgentProfile } from '#src/agent-profiles/services/owned-agent-profiles/owned-agent-profile.ts';
import type { ServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import { BenchNotFoundError } from '#src/benches/errors.ts';

const storedOwnedAgentProfilesPropsSchema = z.object({
  profiles: z.custom<AgentProfileRepository>(),
  assignments: z.custom<AgentProfileBenchRepository>(),
  principals: z.custom<Pick<ServicePrincipalRepository, 'listOwnedBy'>>(),
  updates: z.custom<AgentProfileUpdates>(),
});

/** A person's agent profiles, as that person manages them. Every change is announced to them. A profile that is unknown or another person's throws `AgentProfileNotFoundError`, so ids can't be probed. */
export interface OwnedAgentProfiles {
  list(props: {
    ownerUserId: string;
    includeArchived: boolean;
  }): Promise<OwnedAgentProfile[]>;
  get(key: AgentProfileKey): Promise<OwnedAgentProfile>;
  create(
    props: NewAgentProfile & { ownerUserId: string },
  ): Promise<OwnedAgentProfile>;
  update(
    props: AgentProfileKey & { changes: AgentProfileChanges },
  ): Promise<OwnedAgentProfile>;
  setArchived(
    props: AgentProfileKey & { archived: boolean },
  ): Promise<OwnedAgentProfile>;
  /** Replaces the profile's benches. Throws `DefaultBenchRequiredError` unless the default is one of them or there are none, and `BenchNotFoundError` for a bench that is not the owner's. Nothing is written when it throws. */
  assignBenches(
    props: AgentProfileKey & { assignment: AgentProfileBenchAssignment },
  ): Promise<OwnedAgentProfile>;
}

export class StoredOwnedAgentProfiles implements OwnedAgentProfiles {
  private readonly profiles: AgentProfileRepository;
  private readonly assignments: AgentProfileBenchRepository;
  private readonly principals: Pick<ServicePrincipalRepository, 'listOwnedBy'>;
  private readonly updates: AgentProfileUpdates;

  constructor(props: z.input<typeof storedOwnedAgentProfilesPropsSchema>) {
    const parsed = storedOwnedAgentProfilesPropsSchema.parse(props);
    this.profiles = parsed.profiles;
    this.assignments = parsed.assignments;
    this.principals = parsed.principals;
    this.updates = parsed.updates;
  }

  async list(props: {
    ownerUserId: string;
    includeArchived: boolean;
  }): Promise<OwnedAgentProfile[]> {
    return this.withBenches(await this.profiles.list(props));
  }

  async get(key: AgentProfileKey): Promise<OwnedAgentProfile> {
    return this.withItsBenches(await this.require(key));
  }

  async create(
    props: NewAgentProfile & { ownerUserId: string },
  ): Promise<OwnedAgentProfile> {
    const created = await this.profiles.create(props);
    return this.announced({ ...created, benches: [] });
  }

  async update(
    props: AgentProfileKey & { changes: AgentProfileChanges },
  ): Promise<OwnedAgentProfile> {
    const updated = await this.profiles.update(props);
    if (updated === null) {
      throw new AgentProfileNotFoundError({ agentProfileId: props.id });
    }
    return this.announced(await this.withItsBenches(updated));
  }

  async setArchived(
    props: AgentProfileKey & { archived: boolean },
  ): Promise<OwnedAgentProfile> {
    const updated = await this.profiles.setArchived(props);
    if (updated === null) {
      throw new AgentProfileNotFoundError({ agentProfileId: props.id });
    }
    return this.announced(await this.withItsBenches(updated));
  }

  /**
   * Bench ownership is checked twice on purpose. This service refuses a bench that is not the owner's before any write is attempted, by the same rule the owned task benches use: one of the owner's service accounts with a non-null `benchId`. The repository checks again inside the write transaction, holding the accounts so none is removed before its row is written. The two rules must stay in step.
   */
  async assignBenches(
    props: AgentProfileKey & { assignment: AgentProfileBenchAssignment },
  ): Promise<OwnedAgentProfile> {
    const profile = await this.require(props);
    const benchIds = props.assignment.benches.map(({ benchId }) => benchId);
    const defaultBenchId = props.assignment.defaultBenchId ?? null;
    const defaultIsListed =
      defaultBenchId === null
        ? benchIds.length === 0
        : benchIds.includes(defaultBenchId);
    if (!defaultIsListed) {
      throw new DefaultBenchRequiredError();
    }
    await this.requireOwnedBenches({
      ownerUserId: props.ownerUserId,
      benchIds,
    });

    await this.assignments.replace({
      ownerUserId: props.ownerUserId,
      agentProfileId: profile.id,
      benchIds,
      defaultBenchId,
    });
    return this.announced(await this.withItsBenches(profile));
  }

  private async require(key: AgentProfileKey): Promise<AgentProfile> {
    const profile = await this.profiles.get(key);
    if (profile === null) {
      throw new AgentProfileNotFoundError({ agentProfileId: key.id });
    }
    return profile;
  }

  private async requireOwnedBenches(props: {
    ownerUserId: string;
    benchIds: readonly string[];
  }): Promise<void> {
    const principals = await this.principals.listOwnedBy(props);
    const owned = new Set(
      principals
        .filter((principal) => principal.benchId !== null)
        .map((principal) => principal.id),
    );
    const unowned = props.benchIds.find((benchId) => !owned.has(benchId));
    if (unowned !== undefined) {
      throw new BenchNotFoundError({ benchId: unowned });
    }
  }

  private async withBenches(
    profiles: AgentProfile[],
  ): Promise<OwnedAgentProfile[]> {
    const benches = await this.assignments.listFor({
      agentProfileIds: profiles.map(({ id }) => id),
    });
    return profiles.map((profile) => ({
      ...profile,
      benches: benches.get(profile.id) ?? [],
    }));
  }

  private async withItsBenches(
    profile: AgentProfile,
  ): Promise<OwnedAgentProfile> {
    const benches = await this.assignments.listFor({
      agentProfileIds: [profile.id],
    });
    return { ...profile, benches: benches.get(profile.id) ?? [] };
  }

  private announced(profile: OwnedAgentProfile): OwnedAgentProfile {
    this.updates.announce({
      userId: profile.ownerUserId,
      agentProfileId: profile.id,
    });
    return profile;
  }
}
