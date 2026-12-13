import { type Cookies, redirect } from '@sveltejs/kit';
import { z } from 'zod';
import type { OrphanedObjective } from '#lib/api/objectives-contracts.ts';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { CollapsedInitiativesCookie } from '#lib/objectives/collapse/collapsed-initiatives-cookie.ts';
import {
  type GithubFollowConnectionsState,
  GithubFollowConnections,
} from '#lib/objectives/github-follow-connections.ts';
import type { ObjectivesState } from '#lib/objectives/objectives-view.ts';
import {
  type AuthPageLoadEvent,
  shellDataSchema,
} from '#lib/server/auth-page-loader.ts';
import {
  type GithubFeedLoader,
  MissionControlGithubFeedLoader,
} from '#lib/server/github-feed-loader.ts';
import {
  MissionControlObjectivePageReads,
  type ObjectivePageReads,
} from '#lib/server/objectives/objective-page-reads.ts';
import {
  MissionControlRememberedObjectivesFilter,
  type RememberedObjectivesFilter,
} from '#lib/server/objectives/remembered-objectives-filter.ts';
import type { ObjectivesLoadEvent } from '#lib/server/objectives-loader.ts';

export const objectivesPageLoaderPropsSchema = z.object({
  apiBaseUrl: missionControlBaseUrlSchema,
});

export type ObjectivesPageLoaderProps = z.input<
  typeof objectivesPageLoaderPropsSchema
>;

export type ObjectivesPageLoadEvent = AuthPageLoadEvent &
  ObjectivesLoadEvent & { cookies: Pick<Cookies, 'get'> };

export interface ObjectivesPageData {
  objectives: ObjectivesState;
  /** Every initiative and epic in any status, whatever the filter shows, so an orphan can move onto any of them. */
  everyObjective: ObjectivesState;
  /** Overlays whose initiative or epic left the person's trackers. Empty when Mission Control couldn't say. */
  orphans: OrphanedObjective[];
  /** The owned GitHub connections Track new offers a picker for, from the GitHub feed rather than the objectives. */
  githubConnections: GithubFollowConnectionsState;
  /** The initiatives this viewer folded away, from their cookie, so the first render has them folded. */
  collapsedInitiatives: string[];
}

/** `/objectives`' data for a signed-in person, who lands on the filter they last chose when the URL names none. A failed read never fails the page. */
export interface ObjectivesPageLoader {
  readonly load: (
    event: ObjectivesPageLoadEvent,
  ) => Promise<ObjectivesPageData>;
}

export class MissionControlObjectivesPageLoader implements ObjectivesPageLoader {
  private readonly github: GithubFeedLoader;
  private readonly reads: ObjectivePageReads;
  private readonly remembered: RememberedObjectivesFilter;

  constructor(props: ObjectivesPageLoaderProps) {
    const { apiBaseUrl } = objectivesPageLoaderPropsSchema.parse(props);
    this.github = new MissionControlGithubFeedLoader({ apiBaseUrl });
    this.reads = new MissionControlObjectivePageReads({ apiBaseUrl });
    this.remembered = new MissionControlRememberedObjectivesFilter({
      apiBaseUrl,
    });
  }

  readonly load = async (
    event: ObjectivesPageLoadEvent,
  ): Promise<ObjectivesPageData> => {
    const shell = shellDataSchema.parse(await event.parent());
    if (shell.viewer === null) redirect(303, '/sign-in');

    await this.remembered.applyTo(event);

    const [checklist, github, objectives, everyObjective, orphans] =
      await Promise.all([
        this.reads.checklist(event),
        this.github.read(event),
        this.reads.objectives(event),
        this.reads.everyObjective(event),
        this.reads.orphans(event),
      ]);
    return {
      objectives: this.reads.withConnection({ objectives, checklist, github }),
      everyObjective: this.reads.withConnection({
        objectives: everyObjective,
        checklist,
        github,
      }),
      orphans,
      githubConnections: GithubFollowConnections.from(github),
      collapsedInitiatives: new CollapsedInitiativesCookie({
        viewerId: shell.viewer.id,
      }).parse(event.cookies.get(CollapsedInitiativesCookie.NAME)).ids,
    };
  };
}
