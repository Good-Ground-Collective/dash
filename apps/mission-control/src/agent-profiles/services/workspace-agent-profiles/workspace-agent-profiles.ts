import { z } from 'zod';

import type { AgentGithubAppConnection } from '#src/agent-profiles/contracts/agent-github-app.ts';
import type { AgentProfileBenchAssignment } from '#src/agent-profiles/contracts/agent-profile-benches.ts';
import type {
  AnnounceRevocation,
  RevokedCredentialRuns,
} from '#src/agent-profiles/contracts/revoked-credential-runs.ts';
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
import type { WorkspaceAgentProfile } from '#src/agent-profiles/services/workspace-agent-profiles/workspace-agent-profile.ts';
import type { ServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import { BenchNotFoundError } from '#src/benches/errors.ts';

const storedWorkspaceAgentProfilesPropsSchema = z.object({
  profiles: z.custom<AgentProfileRepository>(),
  assignments: z.custom<AgentProfileBenchRepository>(),
  principals: z.custom<Pick<ServicePrincipalRepository, 'listInWorkspace'>>(),
  updates: z.custom<AgentProfileUpdates>(),
  revokedRuns:
    z.custom<() => Pick<RevokedCredentialRuns, 'revokeAgentGithub'>>(),
  githubApps: z.custom<AgentGithubApps>(),
});

/** A workspace's agent profiles, as its members manage them. Every change is announced to the workspace. A profile that is unknown or another workspace's throws `AgentProfileNotFoundError`, so ids can't be probed. */
export interface WorkspaceAgentProfiles {
  list(props: {
    workspaceId: string;
    includeArchived: boolean;
  }): Promise<WorkspaceAgentProfile[]>;
  get(key: AgentProfileKey): Promise<WorkspaceAgentProfile>;
  create(
    props: NewAgentProfile & { workspaceId: string; ownerUserId: string },
  ): Promise<WorkspaceAgentProfile>;
  update(
    props: AgentProfileKey & { changes: AgentProfileChanges },
  ): Promise<WorkspaceAgentProfile>;
  setArchived(
    props: AgentProfileKey & { archived: boolean },
  ): Promise<WorkspaceAgentProfile>;
  /** Replaces the profile's benches. Throws `DefaultBenchRequiredError` unless the default is one of them or there are none, and `BenchNotFoundError` for a bench that is not the workspace's. Nothing is written when it throws. */
  assignBenches(
    props: AgentProfileKey & {
      assignment: AgentProfileBenchAssignment;
    },
  ): Promise<WorkspaceAgentProfile>;
  /** Connects the App the profile acts as, replacing an earlier one. Throws as `AgentGithubApps.connect` does. */
  connectGithubApp(
    props: AgentProfileKey & { app: AgentGithubAppConnection },
  ): Promise<WorkspaceAgentProfile>;
  /** Also stops the agent's held runs, when there was an App to disconnect. */
  disconnectGithubApp(key: AgentProfileKey): Promise<WorkspaceAgentProfile>;
}

export class StoredWorkspaceAgentProfiles implements WorkspaceAgentProfiles {
  private readonly profiles: AgentProfileRepository;
  private readonly assignments: AgentProfileBenchRepository;
  private readonly principals: Pick<
    ServicePrincipalRepository,
    'listInWorkspace'
  >;
  private readonly updates: AgentProfileUpdates;
  private readonly githubApps: AgentGithubApps;
  private readonly revokedRuns: () => Pick<
    RevokedCredentialRuns,
    'revokeAgentGithub'
  >;

  constructor(props: z.input<typeof storedWorkspaceAgentProfilesPropsSchema>) {
    const parsed = storedWorkspaceAgentProfilesPropsSchema.parse(props);
    this.profiles = parsed.profiles;
    this.assignments = parsed.assignments;
    this.principals = parsed.principals;
    this.updates = parsed.updates;
    this.githubApps = parsed.githubApps;
    this.revokedRuns = parsed.revokedRuns;
  }

  async list(props: {
    workspaceId: string;
    includeArchived: boolean;
  }): Promise<WorkspaceAgentProfile[]> {
    return this.detailed({
      workspaceId: props.workspaceId,
      profiles: await this.profiles.list(props),
    });
  }

  async get(key: AgentProfileKey): Promise<WorkspaceAgentProfile> {
    return this.withDetails(await this.require(key));
  }

  async create(
    props: NewAgentProfile & { workspaceId: string; ownerUserId: string },
  ): Promise<WorkspaceAgentProfile> {
    const created = await this.profiles.create(props);
    return this.announced({ ...created, benches: [], githubApp: null });
  }

  async update(
    props: AgentProfileKey & { changes: AgentProfileChanges },
  ): Promise<WorkspaceAgentProfile> {
    const updated = await this.profiles.update(props);
    if (updated === null) {
      throw new AgentProfileNotFoundError({ agentProfileId: props.id });
    }
    return this.announced(await this.withDetails(updated));
  }

  async setArchived(
    props: AgentProfileKey & { archived: boolean },
  ): Promise<WorkspaceAgentProfile> {
    const updated = await this.profiles.setArchived(props);
    if (updated === null) {
      throw new AgentProfileNotFoundError({ agentProfileId: props.id });
    }
    return this.announced(await this.withDetails(updated));
  }

  /**
   * The benches' workspace is checked twice on purpose. This service refuses a bench before any write is attempted: it must be one of the workspace's service accounts with a non-null `benchId`, whoever paired it. The repository checks the workspace again inside the write transaction, holding the accounts so none is removed before its row is written.
   */
  async assignBenches(
    props: AgentProfileKey & {
      assignment: AgentProfileBenchAssignment;
    },
  ): Promise<WorkspaceAgentProfile> {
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
    await this.requireWorkspaceBenches({
      workspaceId: props.workspaceId,
      benchIds,
    });

    await this.assignments.replace({
      workspaceId: props.workspaceId,
      agentProfileId: profile.id,
      benchIds,
      defaultBenchId,
    });
    return this.announced(await this.withDetails(profile));
  }

  async connectGithubApp(
    props: AgentProfileKey & { app: AgentGithubAppConnection },
  ): Promise<WorkspaceAgentProfile> {
    const profile = await this.require(props);
    await this.githubApps.connect({
      workspaceId: props.workspaceId,
      agentProfileId: profile.id,
      app: props.app,
    });
    return this.announced(await this.withDetails(profile));
  }

  async disconnectGithubApp(
    key: AgentProfileKey,
  ): Promise<WorkspaceAgentProfile> {
    const profile = await this.require(key);
    await this.disconnectAndStopRuns({
      workspaceId: key.workspaceId,
      agentProfileId: profile.id,
    });
    return this.announced(await this.withDetails(profile));
  }

  /**
   * Marks the agent's runs with the removal, and again once it is committed, since a claim takes no
   * lock on the App and may have read it meanwhile.
   */
  private async disconnectAndStopRuns(props: {
    workspaceId: string;
    agentProfileId: string;
  }): Promise<void> {
    let announceMarked: AnnounceRevocation = async () => {};
    const removed = await this.githubApps.disconnect(
      props,
      async (transaction) => {
        announceMarked = await this.revokedRuns().revokeAgentGithub({
          ...props,
          transaction,
        });
      },
    );
    if (!removed) {
      return;
    }

    const announceLate = await this.revokedRuns().revokeAgentGithub({
      ...props,
      claimedBy: new Date(),
    });
    await announceMarked();
    await announceLate();
  }

  private async require(key: AgentProfileKey): Promise<AgentProfile> {
    const profile = await this.profiles.get(key);
    if (profile === null) {
      throw new AgentProfileNotFoundError({ agentProfileId: key.id });
    }
    return profile;
  }

  private async requireWorkspaceBenches(props: {
    workspaceId: string;
    benchIds: readonly string[];
  }): Promise<void> {
    const principals = await this.principals.listInWorkspace({
      workspaceId: props.workspaceId,
    });
    const benches = new Set(
      principals
        .filter((principal) => principal.benchId !== null)
        .map((principal) => principal.id),
    );
    const missing = props.benchIds.find((benchId) => !benches.has(benchId));
    if (missing !== undefined) {
      throw new BenchNotFoundError({ benchId: missing });
    }
  }

  private async detailed(props: {
    workspaceId: string;
    profiles: AgentProfile[];
  }): Promise<WorkspaceAgentProfile[]> {
    const { workspaceId, profiles } = props;
    const agentProfileIds = profiles.map(({ id }) => id);
    const [benches, githubApps] = await Promise.all([
      this.assignments.listFor({ workspaceId, agentProfileIds }),
      this.githubApps.listFor({ workspaceId, agentProfileIds }),
    ]);
    return profiles.map((profile) =>
      this.detailedOne({ profile, benches, githubApps }),
    );
  }

  private async withDetails(
    profile: AgentProfile,
  ): Promise<WorkspaceAgentProfile> {
    const { workspaceId } = profile;
    const agentProfileIds = [profile.id];
    const [benches, githubApps] = await Promise.all([
      this.assignments.listFor({ workspaceId, agentProfileIds }),
      this.githubApps.listFor({ workspaceId, agentProfileIds }),
    ]);
    return this.detailedOne({ profile, benches, githubApps });
  }

  private detailedOne(props: {
    profile: AgentProfile;
    benches: Map<string, AssignedBench[]>;
    githubApps: Map<string, HeldAgentGithubApp>;
  }): WorkspaceAgentProfile {
    return {
      ...props.profile,
      benches: props.benches.get(props.profile.id) ?? [],
      githubApp: props.githubApps.get(props.profile.id) ?? null,
    };
  }

  private announced(profile: WorkspaceAgentProfile): WorkspaceAgentProfile {
    this.updates.announce({
      workspaceId: profile.workspaceId,
      agentProfileId: profile.id,
    });
    return profile;
  }
}
