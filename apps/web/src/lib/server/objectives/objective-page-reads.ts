import { z } from 'zod';
import { HttpObjectives } from '#lib/api/objectives.ts';
import type { OrphanedObjective } from '#lib/api/objectives-contracts.ts';
import {
  HttpMissionControl,
  missionControlBaseUrlSchema,
  type OnboardingReads,
  type SetupChecklistReport,
} from '#lib/api/mission-control.ts';
import type { AuthPageLoadEvent } from '#lib/server/auth-page-loader.ts';
import type { GithubFeedState } from '#lib/github-feed/feed-view.ts';
import { showParam } from '#lib/objectives/objective-filter.ts';
import type { ObjectivesState } from '#lib/objectives/objectives-view.ts';
import {
  MissionControlObjectivesLoader,
  type ObjectivesLoadEvent,
  type ObjectivesLoader,
  type ObjectivesRead,
} from '#lib/server/objectives-loader.ts';

export const objectivePageReadsPropsSchema = z.object({
  apiBaseUrl: missionControlBaseUrlSchema,
});

export type ObjectivePageReadsProps = z.input<
  typeof objectivePageReadsPropsSchema
>;

/** The reads every page that lists objectives shares, so Home's panel and `/objectives` agree on what they show. A failed read never fails the page. */
export interface ObjectivePageReads {
  /** The objectives the page's `?show=` asks for. */
  readonly objectives: (event: ObjectivesLoadEvent) => Promise<ObjectivesRead>;
  /** Every initiative and epic in any status, whatever the page's filter shows, so a move target or a closed epic can still be named. */
  readonly everyObjective: (
    event: ObjectivesLoadEvent,
  ) => Promise<ObjectivesRead>;
  /** Overlays whose initiative or epic left the person's trackers. Empty when Mission Control couldn't say. */
  readonly orphans: (event: AuthPageLoadEvent) => Promise<OrphanedObjective[]>;
  /** `null` when Mission Control couldn't say. */
  readonly checklist: (
    event: AuthPageLoadEvent,
  ) => Promise<SetupChecklistReport | null>;
  /** Adds whether GitHub is connected, which `/objectives` can't say before a connection's first read. */
  readonly withConnection: (props: {
    objectives: ObjectivesRead;
    checklist: SetupChecklistReport | null;
    github: GithubFeedState | null;
  }) => ObjectivesState;
}

export class MissionControlObjectivePageReads implements ObjectivePageReads {
  private readonly apiBaseUrl: string;
  private readonly loader: ObjectivesLoader;

  constructor(props: ObjectivePageReadsProps) {
    this.apiBaseUrl = objectivePageReadsPropsSchema.parse(props).apiBaseUrl;
    this.loader = new MissionControlObjectivesLoader({
      apiBaseUrl: this.apiBaseUrl,
    });
  }

  readonly objectives = (event: ObjectivesLoadEvent): Promise<ObjectivesRead> =>
    this.loader.read(event);

  readonly everyObjective = (
    event: ObjectivesLoadEvent,
  ): Promise<ObjectivesRead> =>
    this.loader.read({
      fetch: event.fetch,
      url: new URL(`?${showParam}=parked,done`, event.url),
    });

  readonly orphans = async (
    event: AuthPageLoadEvent,
  ): Promise<OrphanedObjective[]> => {
    try {
      return await new HttpObjectives({
        baseUrl: this.apiBaseUrl,
        fetch: event.fetch,
      }).listOrphans();
    } catch (error) {
      console.warn(
        `Mission Control did not send orphaned objectives: ${String(error)}`,
      );
      return [];
    }
  };

  readonly checklist = async (
    event: AuthPageLoadEvent,
  ): Promise<SetupChecklistReport | null> => {
    try {
      return await this.missionControl(event).getSetupChecklist();
    } catch (error) {
      console.warn(
        `Mission Control did not report the setup checklist: ${String(error)}`,
      );
      return null;
    }
  };

  readonly withConnection = (props: {
    objectives: ObjectivesRead;
    checklist: SetupChecklistReport | null;
    github: GithubFeedState | null;
  }): ObjectivesState => {
    if (props.objectives.status === 'failed') return props.objectives;
    const feedConnected =
      props.github?.status === 'loaded' &&
      props.github.feed.connections.length > 0;
    const checklistConnected =
      props.checklist?.items.some(
        ({ id, done }) => id === 'connectGitHub' && done,
      ) === true;
    return {
      ...props.objectives,
      githubConnected: feedConnected || checklistConnected,
    };
  };

  private missionControl(event: AuthPageLoadEvent): OnboardingReads {
    return new HttpMissionControl({
      baseUrl: this.apiBaseUrl,
      fetch: event.fetch,
    });
  }
}
