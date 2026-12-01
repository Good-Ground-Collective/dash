import { z } from 'zod';
import type { OrphanedObjective } from '#lib/api/objectives-contracts.ts';
import {
  missionControlBaseUrlSchema,
  type SetupChecklistReport,
} from '#lib/api/mission-control.ts';
import {
  type AuthPageLoadEvent,
  shellDataSchema,
} from '#lib/server/auth-page-loader.ts';
import type { GithubFeedState } from '#lib/github-feed/feed-view.ts';
import type { BenchOverviewsState } from '#lib/benches/bench-overview.ts';
import type { BriefingState } from '#lib/briefing/briefing-view.ts';
import type { ObjectivesState } from '#lib/objectives/objectives-view.ts';
import {
  type AgentSessionsLoader,
  type AgentSessionsState,
  MissionControlAgentSessionsLoader,
} from '#lib/server/agents/agent-sessions-loader.ts';
import {
  type BenchesLoader,
  MissionControlBenchesLoader,
} from '#lib/server/benches/benches-loader.ts';
import {
  type BriefingLoader,
  MissionControlBriefingLoader,
} from '#lib/server/briefing/briefing-loader.ts';
import {
  type GithubFeedLoader,
  MissionControlGithubFeedLoader,
} from '#lib/server/github-feed-loader.ts';
import {
  MissionControlObjectivePageReads,
  type ObjectivePageReads,
} from '#lib/server/objectives/objective-page-reads.ts';
import type { ObjectivesLoadEvent } from '#lib/server/objectives-loader.ts';

export const homeLoaderPropsSchema = z.object({
  apiBaseUrl: missionControlBaseUrlSchema,
});

export type HomeLoaderProps = z.input<typeof homeLoaderPropsSchema>;

export type HomeLoadEvent = AuthPageLoadEvent & ObjectivesLoadEvent;

export interface HomePageData {
  /** `null` when signed out or when Mission Control couldn't say, and home then leaves the card out. */
  checklist: SetupChecklistReport | null;
  /** `null` when signed out. */
  github: GithubFeedState | null;
  /** `null` when signed out. */
  objectives: ObjectivesState | null;
  /** Every initiative and epic in any status, whatever the page's filter shows, so Since yesterday can place a merge under an epic that has closed. `null` when signed out. */
  everyObjective: ObjectivesState | null;
  /** Overlays whose initiative or epic left the person's trackers. Empty when signed out or when Mission Control couldn't say. */
  orphans: OrphanedObjective[];
  /** `null` when signed out. */
  briefing: BriefingState | null;
  /** `null` when signed out. A failed read is `failed`, so Agents now can say so rather than claim no agent is active. */
  agents: AgentSessionsState | null;
  /** `null` when signed out. A failed read is `failed`, so Benches can say so rather than claim none are paired. */
  benches: BenchOverviewsState | null;
}

/** Home's data for a signed-in person: the setup checklist, objectives, the GitHub feed, the briefing, agents and benches, read side by side. */
export interface HomeLoader {
  readonly load: (event: HomeLoadEvent) => Promise<HomePageData>;
}

export class MissionControlHomeLoader implements HomeLoader {
  private readonly github: GithubFeedLoader;
  private readonly reads: ObjectivePageReads;
  private readonly briefing: BriefingLoader;
  private readonly agents: AgentSessionsLoader;
  private readonly benches: BenchesLoader;

  constructor(props: HomeLoaderProps) {
    const { apiBaseUrl } = homeLoaderPropsSchema.parse(props);
    this.github = new MissionControlGithubFeedLoader({ apiBaseUrl });
    this.reads = new MissionControlObjectivePageReads({ apiBaseUrl });
    this.briefing = new MissionControlBriefingLoader({ apiBaseUrl });
    this.agents = new MissionControlAgentSessionsLoader({ apiBaseUrl });
    this.benches = new MissionControlBenchesLoader({ apiBaseUrl });
  }

  readonly load = async (event: HomeLoadEvent): Promise<HomePageData> => {
    const shell = shellDataSchema.parse(await event.parent());
    if (shell.viewer === null) {
      return {
        checklist: null,
        github: null,
        objectives: null,
        everyObjective: null,
        orphans: [],
        briefing: null,
        agents: null,
        benches: null,
      };
    }

    const [
      checklist,
      github,
      objectives,
      everyObjective,
      orphans,
      briefing,
      agents,
      benches,
    ] = await Promise.all([
      this.reads.checklist(event),
      this.github.read(event),
      this.reads.objectives(event),
      this.reads.everyObjective(event),
      this.reads.orphans(event),
      this.briefing.read(event),
      this.agents.read(event),
      this.benches.read(event),
    ]);
    return {
      checklist,
      github,
      objectives: this.reads.withConnection({
        objectives,
        checklist,
        github,
      }),
      everyObjective: this.reads.withConnection({
        objectives: everyObjective,
        checklist,
        github,
      }),
      orphans,
      briefing,
      agents,
      benches,
    };
  };
}
