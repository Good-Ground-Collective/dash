import type { AgentProfile } from '#lib/api/agent-profiles/agent-profile-contracts.ts';
import type {
  ClaudeToken,
  FiveHour,
} from '#lib/api/claude-tokens/claude-token-contracts.ts';

/** A bench of the owner's, as an agent can be assigned to it. */
export interface OwnedBench {
  /** The bench's service account id, which assignments name. */
  id: string;
  name: string;
}

export interface BenchChoice extends OwnedBench {
  assigned: boolean;
  isDefault: boolean;
}

export interface PluginChoice {
  id: string;
  selected: boolean;
}

/** A Claude token of the owner's, as an agent can be lent it. */
export interface TokenChoice {
  id: string;
  label: string;
  lastFour: string;
  broken: boolean;
  lent: boolean;
  pinned: boolean;
  fiveHour: FiveHour | null;
}

/** What the agent pages show about a profile. */
export class AgentProfileView {
  static pluginCount(profile: AgentProfile): string {
    const count = profile.plugins.length;
    return `${count} ${count === 1 ? 'plugin' : 'plugins'}`;
  }

  static defaultBenchName(profile: AgentProfile): string | null {
    return (
      profile.benches.find(({ isDefault }) => isDefault)?.benchName ?? null
    );
  }

  /** The profiles in the order given, with the archived ones apart. */
  static byArchived(profiles: readonly AgentProfile[]) {
    return {
      active: profiles.filter(({ archivedAt }) => archivedAt === null),
      archived: profiles.filter(({ archivedAt }) => archivedAt !== null),
    };
  }

  /** Every plugin the owner's benches report plus any the profile already has, by id. */
  static pluginChoices(props: {
    profile: AgentProfile;
    reported: readonly string[];
  }): PluginChoice[] {
    const selected = new Set(props.profile.plugins);
    return [...new Set([...props.reported, ...selected])]
      .toSorted((left, right) => left.localeCompare(right))
      .map((id) => ({ id, selected: selected.has(id) }));
  }

  /** The owner's benches by name, each with whether the profile may run on it. */
  static benchChoices(props: {
    profile: AgentProfile;
    benches: readonly OwnedBench[];
  }): BenchChoice[] {
    return props.benches
      .toSorted((left, right) => left.name.localeCompare(right.name))
      .map(({ id, name }) => {
        const assigned = props.profile.benches.find(
          (bench) => bench.benchId === id,
        );
        return {
          id,
          name,
          assigned: assigned !== undefined,
          isDefault: assigned?.isDefault ?? false,
        };
      });
  }

  /** The owner's tokens in the order given, each with whether the profile may use it. */
  static tokenChoices(props: {
    profileId: string;
    tokens: readonly ClaudeToken[];
  }): TokenChoice[] {
    return props.tokens.map(
      ({ id, label, lastFour, broken, fiveHour, lentTo }) => {
        const loan = lentTo.find(
          ({ agentProfileId }) => agentProfileId === props.profileId,
        );
        return {
          id,
          label,
          lastFour,
          broken,
          lent: loan !== undefined,
          pinned: loan?.pinned ?? false,
          fiveHour,
        };
      },
    );
  }
}
