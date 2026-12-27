import { error, redirect } from '@sveltejs/kit';
import { z } from 'zod';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import type { TrackerMapping } from '#lib/api/tracker-mappings/tracker-mapping-contracts.ts';
import { HttpTrackerMappings } from '#lib/api/tracker-mappings/tracker-mappings.ts';
import {
  type AuthPageLoadEvent,
  shellDataSchema,
} from '#lib/server/auth-page-loader.ts';
import { MappingScopes } from '#lib/tracker-mappings/mapping-scopes.ts';

export const mappingPageLoaderPropsSchema = z.object({
  apiBaseUrl: missionControlBaseUrlSchema,
});

export type MappingPageState =
  | { status: 'loaded'; mapping: TrackerMapping; detail: string }
  | { status: 'failed' };

/**
 * Reads the mapping one organization's or space's page shows. A failed read never fails the page,
 * and a workspace with no mapping of it answers 404.
 */
export interface MappingPageLoader {
  readonly github: (
    event: AuthPageLoadEvent & { params: { org: string } },
  ) => Promise<{ page: MappingPageState }>;
  readonly jira: (
    event: AuthPageLoadEvent & { params: { site: string; space: string } },
  ) => Promise<{ page: MappingPageState }>;
}

export class MissionControlMappingPageLoader implements MappingPageLoader {
  private readonly apiBaseUrl: string;

  constructor(props: z.input<typeof mappingPageLoaderPropsSchema>) {
    this.apiBaseUrl = mappingPageLoaderPropsSchema.parse(props).apiBaseUrl;
  }

  readonly github = async (
    event: AuthPageLoadEvent & { params: { org: string } },
  ): Promise<{ page: MappingPageState }> =>
    this.read(event, MappingScopes.githubKey(event.params.org));

  readonly jira = async (
    event: AuthPageLoadEvent & { params: { site: string; space: string } },
  ): Promise<{ page: MappingPageState }> =>
    this.read(
      event,
      MappingScopes.jiraKey(event.params.site, event.params.space),
    );

  private async read(
    event: AuthPageLoadEvent,
    scopeKey: string,
  ): Promise<{ page: MappingPageState }> {
    const { viewer } = shellDataSchema.parse(await event.parent());
    if (viewer === null) redirect(303, '/sign-in');

    const page = await this.fetch(event, scopeKey);
    if (page === null) error(404, 'No such mapping in this workspace');
    return { page };
  }

  private async fetch(
    event: AuthPageLoadEvent,
    scopeKey: string,
  ): Promise<MappingPageState | null> {
    const client = new HttpTrackerMappings({
      baseUrl: this.apiBaseUrl,
      fetch: event.fetch,
    });
    try {
      const { mappings } = await client.list();
      const summary = mappings.find(
        (candidate) => candidate.scopeKey === scopeKey,
      );
      if (summary === undefined) return null;
      return {
        status: 'loaded',
        mapping: await client.get(summary.id),
        detail: MappingScopes.detail(summary),
      };
    } catch (cause) {
      console.warn(`Mission Control did not send a mapping: ${String(cause)}`);
      return { status: 'failed' };
    }
  }
}
