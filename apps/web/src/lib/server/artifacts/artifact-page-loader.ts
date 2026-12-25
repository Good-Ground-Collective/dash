import { error, redirect, type ServerLoadEvent } from '@sveltejs/kit';
import { z } from 'zod';
import type { ArtifactComment } from '#lib/api/artifact-comments/artifact-comment-contracts.ts';
import { HttpArtifactComments } from '#lib/api/artifact-comments/http-artifact-comments.ts';
import type { ArtifactLibraryDetail } from '#lib/api/artifacts/artifact-library-contracts.ts';
import { HttpArtifactLibrary } from '#lib/api/artifacts/http-artifact-library.ts';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { ReturnTo } from '#lib/auth/return-to.ts';
import { ArtifactLibraryWording } from '#lib/artifacts/library/artifact-library-wording.ts';
import {
  type AuthPageLoadEvent,
  shellDataSchema,
} from '#lib/server/auth-page-loader.ts';

export const artifactPageLoaderPropsSchema = z.object({
  apiBaseUrl: missionControlBaseUrlSchema,
});

export type ArtifactPageLoaderProps = z.input<
  typeof artifactPageLoaderPropsSchema
>;

export type ArtifactPageEvent = AuthPageLoadEvent &
  Pick<ServerLoadEvent, 'params' | 'url'>;

/** The artifact with its comments, `no-active-workspace` for a signed-in person who has none, or `failed` when Mission Control didn't send it. */
export type ArtifactPageState =
  | {
      status: 'loaded';
      artifact: ArtifactLibraryDetail;
      /** The comments on the artifact, newest last. `null` when Mission Control couldn't send them. */
      comments: ArtifactComment[] | null;
    }
  | { status: 'no-active-workspace' }
  | { status: 'failed' };

/** What reading the artifact itself came to, before its comments are added. */
type ArtifactRead =
  | { status: 'loaded'; artifact: ArtifactLibraryDetail }
  | { status: 'no-active-workspace' }
  | { status: 'failed' };

export interface ArtifactPageData {
  state: ArtifactPageState;
}

/** `/artifacts/[artifactId]`' data for a signed-in person: the artifact's accepted versions and its comments, with or without a question. A failed read never fails the page. */
export interface ArtifactPageLoader {
  /** Sends a signed-out visitor to sign-in, back to this address afterwards. Answers 404 for an artifact of another workspace, one that doesn't exist and one with no accepted version. */
  readonly load: (event: ArtifactPageEvent) => Promise<ArtifactPageData>;
}

export class MissionControlArtifactPageLoader implements ArtifactPageLoader {
  private readonly apiBaseUrl: string;

  constructor(props: ArtifactPageLoaderProps) {
    this.apiBaseUrl = artifactPageLoaderPropsSchema.parse(props).apiBaseUrl;
  }

  readonly load = async (
    event: ArtifactPageEvent,
  ): Promise<ArtifactPageData> => {
    const shell = shellDataSchema.parse(await event.parent());
    if (shell.viewer === null) redirect(303, this.signInAddress(event));

    const artifactId = z.uuid().safeParse(event.params['id']);
    if (!artifactId.success) error(404, ArtifactLibraryWording.NOT_FOUND);

    const [read, comments] = await Promise.all([
      this.artifact({ event, artifactId: artifactId.data }),
      this.comments({ event, artifactId: artifactId.data }),
    ]);
    if (read.status !== 'loaded') return { state: read };

    return { state: { ...read, comments } };
  };

  private signInAddress(event: ArtifactPageEvent): string {
    return ReturnTo.signInFor(`${event.url.pathname}${event.url.search}`);
  }

  private async artifact(props: {
    event: ArtifactPageEvent;
    artifactId: string;
  }): Promise<ArtifactRead> {
    try {
      const artifact = await new HttpArtifactLibrary({
        baseUrl: this.apiBaseUrl,
        fetch: props.event.fetch,
      }).find({ artifactId: props.artifactId });
      return { status: 'loaded', artifact };
    } catch (failure) {
      if (failure instanceof MissionControlError && failure.status === 401) {
        redirect(303, this.signInAddress(props.event));
      }
      if (failure instanceof MissionControlError && failure.status === 404) {
        error(404, ArtifactLibraryWording.NOT_FOUND);
      }
      if (
        failure instanceof MissionControlError &&
        failure.code === 'NO_ACTIVE_WORKSPACE'
      ) {
        return { status: 'no-active-workspace' };
      }
      console.warn(
        `Mission Control did not send the artifact: ${String(failure)}`,
      );
      return { status: 'failed' };
    }
  }

  private async comments(props: {
    event: ArtifactPageEvent;
    artifactId: string;
  }): Promise<ArtifactComment[] | null> {
    try {
      return await new HttpArtifactComments({
        baseUrl: this.apiBaseUrl,
        fetch: props.event.fetch,
      }).list({ artifactId: props.artifactId });
    } catch (failure) {
      console.warn(
        `Mission Control did not send the comments on the artifact: ${String(failure)}`,
      );
      return null;
    }
  }
}
