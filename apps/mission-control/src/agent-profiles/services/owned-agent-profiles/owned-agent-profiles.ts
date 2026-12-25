import { z } from 'zod';

import type { AgentGithubAppConnection } from '#src/agent-profiles/contracts/agent-github-app.ts';
import type { AgentProfileBenchAssignment } from '#src/agent-profiles/contracts/agent-profile-benches.ts';
import type {
  AgentProfileChanges,
  NewAgentProfile,
} from '#src/agent-profiles/contracts/agent-profiles.ts';
import {
  AgentProfileNotFoundError,
  DefaultBenchRequiredError,
} from '#src/agent-profiles/errors.ts';
import type { AssignedBench } from '#src/agent-profiles/repositories/agent-profile-benches/assigned-bench.ts';
import type { AgentProfileBenchRepository } from '#src/agent-profiles/repositories/agent-profile-benches/agent-profile-bench-repository.ts';
import type {
  AgentProfile,
  AgentProfileKey,
  AgentProfileRepository,
} from '#src/agent-profiles/repositories/agent-profiles/agent-profile-repository.ts';
import type { HeldAgentGithubApp } from '#src/agent-profiles/services/agent-app-key-vault/held-agent-github-app.ts';
import type { AgentGithubApps } from '#src/agent-profiles/services/agent-github-apps/agent-github-apps.ts';
import type { AgentProfileUpdates } from '#src/agent-profiles/services/agent-profile-updates/agent-profile-updates.ts';
import type { OwnedAgentProfile } from '#src/agent-profiles/services/owned-agent-profiles/owned-agent-profile.ts';
import type { ServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import { BenchNotFoundError } from '#src/benches/errors.ts';

const storedOwnedAgentProfilesPropsSchema = z.object({
  profiles: z.custom<AgentProfileRepository>(),
  assignments: z.custom<AgentProfileBenchRepository>(),
  principals: z.custom<Pick<ServicePrincipalRepository, 'listInWorkspace'>>(),
  updates: z.custom<AgentProfileUpdates>(),
  githubApps: z.custom<AgentGithubApps>(),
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
  /** Replaces the profile's benches. Throws `DefaultBenchRequiredError` unless the default is one of them or there are none, and `BenchNotFoundError` for a bench the owner did not pair in `workspaceId`. Nothing is written when it throws. */
  assignBenches(
    props: AgentProfileKey & {
      workspaceId: string;
      assignment: AgentProfileBenchAssignment;
    },
  ): Promise<OwnedAgentProfile>;
  /** Connects the App the profile acts as, replacing an earlier one. Throws as `AgentGithubApps.connect` does. */
  connectGithubApp(
    props: AgentProfileKey & { app: AgentGithubAppConnection },
  ): Promise<OwnedAgentProfile>;
  disconnectGithubApp(key: AgentProfileKey): Promise<OwnedAgentProfile>;
}

export class StoredOwnedAgentProfiles implements OwnedAgentProfiles {
  private readonly profiles: AgentProfileRepository;
  private readonly assignments: AgentProfileBenchRepository;
  private readonly principals: Pick<
    ServicePrincipalRepository,
    'listInWorkspace'
  >;
  private readonly updates: AgentProfileUpdates;
  private readonly githubApps: AgentGithubApps;

  constructor(props: z.input<typeof storedOwnedAgentProfilesPropsSchema>) {
    const parsed = storedOwnedAgentProfilesPropsSchema.parse(props);
    this.profiles = parsed.profiles;
    this.assignments = parsed.assignments;
    this.principals = parsed.principals;
    this.updates = parsed.updates;
    this.githubApps = parsed.githubApps;
  }

  async list(props: {
    ownerUserId: string;
    includeArchived: boolean;
  }): Promise<OwnedAgentProfile[]> {
    return this.detailed(await this.profiles.list(props));
  }

  async get(key: AgentProfileKey): Promise<OwnedAgentProfile> {
    return this.withDetails(await this.require(key));
  }

  async create(
    props: NewAgentProfile & { ownerUserId: string },
  ): Promise<OwnedAgentProfile> {
    const created = await this.profiles.create(props);
    return this.announced({ ...created, benches: [], githubApp: null });
  }

  async update(
    props: AgentProfileKey & { changes: AgentProfileChanges },
  ): Promise<OwnedAgentProfile> {
    const updated = await this.profiles.update(props);
    if (updated === null) {
      throw new AgentProfileNotFoundError({ agentProfileId: props.id });
    }
    return this.announced(await this.withDetails(updated));
  }

  async setArchived(
    props: AgentProfileKey & { archived: boolean },
  ): Promise<OwnedAgentProfile> {
    const updated = await this.profiles.setArchived(props);
    if (updated === null) {
      throw new AgentProfileNotFoundError({ agentProfileId: props.id });
    }
    return this.announced(await this.withDetails(updated));
  }

  /**
   * Bench ownership is checked twice on purpose. This service refuses a bench before any write is attempted, by the same rule the owned task benches use: one of the workspace's service accounts with a non-null `benchId` that the owner created. A colleague's bench is left out because a profile is still its owner's and runs only on their own benches. The repository checks the owner again inside the write transaction, holding the accounts so none is removed before its row is written.
   */
  async assignBenches(
    props: AgentProfileKey & {
      workspaceId: string;
      assignment: AgentProfileBenchAssignment;
    },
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
      workspaceId: props.workspaceId,
      benchIds,
    });

    await this.assignments.replace({
      ownerUserId: props.ownerUserId,
      agentProfileId: profile.id,
      benchIds,
      defaultBenchId,
    });
    return this.announced(await this.withDetails(profile));
  }

  async connectGithubApp(
    props: AgentProfileKey & { app: AgentGithubAppConnection },
  ): Promise<OwnedAgentProfile> {
    const profile = await this.require(props);
    await this.githubApps.connect({
      agentProfileId: profile.id,
      app: props.app,
    });
    return this.announced(await this.withDetails(profile));
  }

  async disconnectGithubApp(key: AgentProfileKey): Promise<OwnedAgentProfile> {
    const profile = await this.require(key);
    await this.githubApps.disconnect({ agentProfileId: profile.id });
    return this.announced(await this.withDetails(profile));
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
    workspaceId: string;
    benchIds: readonly string[];
  }): Promise<void> {
    const principals = await this.principals.listInWorkspace({
      workspaceId: props.workspaceId,
    });
    const owned = new Set(
      principals
        .filter(
          (principal) =>
            principal.benchId !== null &&
            principal.ownerUserId === props.ownerUserId,
        )
        .map((principal) => principal.id),
    );
    const unowned = props.benchIds.find((benchId) => !owned.has(benchId));
    if (unowned !== undefined) {
      throw new BenchNotFoundError({ benchId: unowned });
    }
  }

  private async detailed(
    profiles: AgentProfile[],
  ): Promise<OwnedAgentProfile[]> {
    const agentProfileIds = profiles.map(({ id }) => id);
    const [benches, githubApps] = await Promise.all([
      this.assignments.listFor({ agentProfileIds }),
      this.githubApps.listFor({ agentProfileIds }),
    ]);
    return profiles.map((profile) =>
      this.detailedOne({ profile, benches, githubApps }),
    );
  }

  private async withDetails(profile: AgentProfile): Promise<OwnedAgentProfile> {
    const agentProfileIds = [profile.id];
    const [benches, githubApps] = await Promise.all([
      this.assignments.listFor({ agentProfileIds }),
      this.githubApps.listFor({ agentProfileIds }),
    ]);
    return this.detailedOne({ profile, benches, githubApps });
  }

  private detailedOne(props: {
    profile: AgentProfile;
    benches: Map<string, AssignedBench[]>;
    githubApps: Map<string, HeldAgentGithubApp>;
  }): OwnedAgentProfile {
    return {
      ...props.profile,
      benches: props.benches.get(props.profile.id) ?? [],
      githubApp: props.githubApps.get(props.profile.id) ?? null,
    };
  }

  private announced(profile: OwnedAgentProfile): OwnedAgentProfile {
    this.updates.announce({
      userId: profile.ownerUserId,
      agentProfileId: profile.id,
    });
    return profile;
  }
}
