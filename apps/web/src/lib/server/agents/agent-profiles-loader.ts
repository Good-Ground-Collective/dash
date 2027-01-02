import { error, redirect, type ServerLoadEvent } from '@sveltejs/kit';
import { z } from 'zod';
import type { AgentProfile } from '#lib/api/agent-profiles/agent-profile-contracts.ts';
import {
  type AgentProfilesClient,
  HttpAgentProfiles,
} from '#lib/api/agent-profiles/agent-profiles.ts';
import { HttpClaudeTokens } from '#lib/api/claude-tokens/claude-tokens.ts';
import { HttpJiraAgentAccess } from '#lib/api/jira-agent-access/jira-agent-access.ts';
import {
  HttpMissionControl,
  missionControlBaseUrlSchema,
} from '#lib/api/mission-control.ts';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import {
  AgentProfileView,
  type BenchChoice,
  type PluginChoice,
  type TokenChoice,
} from '#lib/agent-profiles/agent-profile-view.ts';
import {
  JiraAgentAccessFlow,
  type JiraAgentAccessState,
} from '#lib/connections/agent-access/jira-agent-access-flow.ts';
import {
  type AuthPageLoadEvent,
  shellDataSchema,
} from '#lib/server/auth-page-loader.ts';
import {
  type BenchToolingReader,
  MissionControlBenchToolingReader,
} from '#lib/server/benches/bench-tooling-reader.ts';

const notFound = 'That agent isn’t in this workspace, or it’s gone.';

export const agentProfilesLoaderPropsSchema = z.object({
  apiBaseUrl: missionControlBaseUrlSchema,
});

export type AgentProfilesLoaderProps = z.input<
  typeof agentProfilesLoaderPropsSchema
>;

export type AgentProfilesState =
  { status: 'loaded'; profiles: AgentProfile[] } | { status: 'failed' };

export type AgentProfileState =
  | {
      status: 'loaded';
      profile: AgentProfile;
      plugins: PluginChoice[];
      /** `null` when Mission Control couldn't list the person's Claude tokens. */
      tokens: TokenChoice[] | null;
      /** `null` when Mission Control couldn't list the workspace's benches. */
      benches: BenchChoice[] | null;
      jira: JiraAgentAccessState;
    }
  | { status: 'failed' };

export type AgentProfilePageEvent = AuthPageLoadEvent &
  Pick<ServerLoadEvent, 'params'>;

interface WorkspaceBenches {
  /** The workspace's benches, with the id each daemon reports under. */
  list: { id: string; name: string; benchId: string }[];
}

/** Reads the agent pages under Settings. A failed read never fails the page. */
export interface AgentProfilesLoader {
  /** `/settings/agents`, for a signed-in person. */
  readonly list: (
    event: AuthPageLoadEvent,
  ) => Promise<{ agents: AgentProfilesState }>;
  /** `/settings/agents/[id]`, for a signed-in person. Answers 404 for a profile that isn't in their workspace. */
  readonly profile: (
    event: AgentProfilePageEvent,
  ) => Promise<{ agent: AgentProfileState }>;
}

export class MissionControlAgentProfilesLoader implements AgentProfilesLoader {
  private readonly apiBaseUrl: string;
  private readonly tooling: BenchToolingReader;

  constructor(props: AgentProfilesLoaderProps) {
    this.apiBaseUrl = agentProfilesLoaderPropsSchema.parse(props).apiBaseUrl;
    this.tooling = new MissionControlBenchToolingReader({
      apiBaseUrl: this.apiBaseUrl,
    });
  }

  readonly list = async (
    event: AuthPageLoadEvent,
  ): Promise<{ agents: AgentProfilesState }> => {
    await this.signedIn(event);
    try {
      const profiles = await this.client(event).list();
      return { agents: { status: 'loaded', profiles } };
    } catch (failure) {
      console.warn(
        `Mission Control did not list agent profiles: ${String(failure)}`,
      );
      return { agents: { status: 'failed' } };
    }
  };

  readonly profile = async (
    event: AgentProfilePageEvent,
  ): Promise<{ agent: AgentProfileState }> => {
    await this.signedIn(event);
    const id = z.uuid().safeParse(event.params['id']);
    if (!id.success) error(404, notFound);

    const listing = this.benches(event);
    const [profile, benches, reported, tokens, jira] = await Promise.all([
      this.read({ event, id: id.data }),
      listing,
      listing.then((found) => this.reportedPlugins({ event, benches: found })),
      this.tokens({ event, profileId: id.data }),
      this.jira(event),
    ]);
    if (profile === null) return { agent: { status: 'failed' } };

    return {
      agent: {
        status: 'loaded',
        profile,
        plugins: AgentProfileView.pluginChoices({ profile, reported }),
        tokens,
        jira,
        benches:
          benches === null
            ? null
            : AgentProfileView.benchChoices({
                profile,
                benches: benches.list,
              }),
      },
    };
  };

  private async signedIn(event: AuthPageLoadEvent): Promise<void> {
    const shell = shellDataSchema.parse(await event.parent());
    if (shell.viewer === null) redirect(303, '/sign-in');
  }

  private client(event: AuthPageLoadEvent): AgentProfilesClient {
    return new HttpAgentProfiles({
      baseUrl: this.apiBaseUrl,
      fetch: event.fetch,
    });
  }

  /** `null` when Mission Control could not read it. */
  private async read(props: {
    event: AuthPageLoadEvent;
    id: string;
  }): Promise<AgentProfile | null> {
    try {
      return await this.client(props.event).get({ id: props.id });
    } catch (failure) {
      if (failure instanceof MissionControlError && failure.status === 404) {
        error(404, notFound);
      }
      console.warn(
        `Mission Control did not send agent profile ${props.id}: ${String(failure)}`,
      );
      return null;
    }
  }

  /** `null` when Mission Control could not list them. */
  private async tokens(props: {
    event: AuthPageLoadEvent;
    profileId: string;
  }): Promise<TokenChoice[] | null> {
    try {
      const tokens = await new HttpClaudeTokens({
        baseUrl: this.apiBaseUrl,
        fetch: props.event.fetch,
      }).listTokens();
      return AgentProfileView.tokenChoices({
        profileId: props.profileId,
        tokens,
      });
    } catch (failure) {
      console.warn(
        `Mission Control did not list Claude tokens: ${String(failure)}`,
      );
      return null;
    }
  }

  /** What agents use on the workspace's Jira sites. */
  private async jira(event: AuthPageLoadEvent): Promise<JiraAgentAccessState> {
    const reading = await new JiraAgentAccessFlow({
      access: new HttpJiraAgentAccess({
        baseUrl: this.apiBaseUrl,
        fetch: event.fetch,
        timeoutMs: 5000,
      }),
    }).read();
    if (reading.kind !== 'failed') return reading;

    console.warn(
      `Mission Control did not send Jira agent access: ${reading.reason}`,
    );
    return { kind: 'failed' };
  }

  /** The service accounts that are benches, the same rule Mission Control assigns by. `null` when it could not list them. */
  private async benches(
    event: AuthPageLoadEvent,
  ): Promise<WorkspaceBenches | null> {
    try {
      const accounts = await new HttpMissionControl({
        baseUrl: this.apiBaseUrl,
        fetch: event.fetch,
      }).listServiceAccounts();
      return {
        list: accounts.flatMap(({ id, name, benchId }) =>
          benchId === null ? [] : [{ id, name, benchId }],
        ),
      };
    } catch (failure) {
      console.warn(`Mission Control did not list benches: ${String(failure)}`);
      return null;
    }
  }

  private async reportedPlugins(props: {
    event: AuthPageLoadEvent;
    benches: WorkspaceBenches | null;
  }): Promise<string[]> {
    const tooling = await this.tooling.read({
      fetch: props.event.fetch,
      benchIds: props.benches?.list.map(({ benchId }) => benchId) ?? [],
    });
    return Object.values(tooling).flatMap(({ plugins }) =>
      plugins.map(({ id }) => id),
    );
  }
}
