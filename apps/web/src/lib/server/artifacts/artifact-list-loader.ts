import { redirect, type ServerLoadEvent } from '@sveltejs/kit';
import { z } from 'zod';
import type { ArtifactLibraryList } from '#lib/api/artifacts/artifact-library-contracts.ts';
import { HttpArtifactLibrary } from '#lib/api/artifacts/http-artifact-library.ts';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { ReturnTo } from '#lib/auth/return-to.ts';
import {
  ArtifactLibraryFilter,
  type ArtifactLibraryFilterState,
} from '#lib/artifacts/library/artifact-library-filter.ts';
import {
  type AuthPageLoadEvent,
  shellDataSchema,
} from '#lib/server/auth-page-loader.ts';

export const artifactListLoaderPropsSchema = z.object({
  apiBaseUrl: missionControlBaseUrlSchema,
});

export type ArtifactListLoaderProps = z.input<
  typeof artifactListLoaderPropsSchema
>;

export type ArtifactListPageEvent = AuthPageLoadEvent &
  Pick<ServerLoadEvent, 'url'>;

/** The first page of the list, `no-active-workspace` for a signed-in person who has none, or `failed` when Mission Control didn't send it. */
export type ArtifactListState =
  | { status: 'loaded'; page: ArtifactLibraryList }
  | { status: 'no-active-workspace' }
  | { status: 'failed' };

export interface ArtifactListPageData {
  list: ArtifactListState;
  /** What the address narrowed the list to, as the loader applied it. */
  filter: ArtifactLibraryFilterState;
}

/** `/artifacts`' data for a signed-in person: the newest artifacts published in their active workspace, narrowed by the address's `kind` and `query`. A failed read never fails the page. */
export interface ArtifactListLoader {
  /** Sends a signed-out visitor to sign-in, back to this address afterwards. */
  readonly load: (
    event: ArtifactListPageEvent,
  ) => Promise<ArtifactListPageData>;
}

export class MissionControlArtifactListLoader implements ArtifactListLoader {
  private readonly apiBaseUrl: string;

  constructor(props: ArtifactListLoaderProps) {
    this.apiBaseUrl = artifactListLoaderPropsSchema.parse(props).apiBaseUrl;
  }

  readonly load = async (
    event: ArtifactListPageEvent,
  ): Promise<ArtifactListPageData> => {
    const shell = shellDataSchema.parse(await event.parent());
    if (shell.viewer === null) {
      redirect(
        303,
        ReturnTo.signInFor(`${event.url.pathname}${event.url.search}`),
      );
    }

    const filter = ArtifactLibraryFilter.of(event.url);
    try {
      const page = await new HttpArtifactLibrary({
        baseUrl: this.apiBaseUrl,
        fetch: event.fetch,
      }).list({ kind: filter.kind ?? undefined, query: filter.query });
      return { list: { status: 'loaded', page }, filter };
    } catch (failure) {
      if (failure instanceof MissionControlError && failure.status === 401) {
        redirect(
          303,
          ReturnTo.signInFor(`${event.url.pathname}${event.url.search}`),
        );
      }
      if (
        failure instanceof MissionControlError &&
        failure.code === 'NO_ACTIVE_WORKSPACE'
      ) {
        return { list: { status: 'no-active-workspace' }, filter };
      }
      console.warn(
        `Mission Control did not send the artifacts: ${String(failure)}`,
      );
      return { list: { status: 'failed' }, filter };
    }
  };
}
