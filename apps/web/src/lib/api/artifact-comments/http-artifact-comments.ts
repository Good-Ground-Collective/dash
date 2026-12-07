import { z } from 'zod';
import {
  type ArtifactComment,
  artifactCommentSchema,
  artifactCommentsSchema,
} from '#lib/api/artifact-comments/artifact-comment-contracts.ts';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { MissionControlEndpoint } from '#lib/api/mission-control-endpoint.ts';

export const httpArtifactCommentsPropsSchema = z.object({
  baseUrl: missionControlBaseUrlSchema,
  fetch: z.custom<typeof fetch>((value) => value instanceof Function),
  timeoutMs: z.number().int().positive().default(5000),
});

export type HttpArtifactCommentsProps = z.input<
  typeof httpArtifactCommentsPropsSchema
>;

/** The comments on an artifact. */
export interface ArtifactCommentReads {
  /** Rejects with a `MissionControlError` when signed out (401) or the artifact is not the person's (404). */
  list(props: { artifactId: string }): Promise<ArtifactComment[]>;
}

/** What the signed-in person can say about an artifact. */
export interface ArtifactCommentWrites {
  /** Posts a general note on `version`, pinned to no element. Mission Control hands it to the agent as an `artifact.comment` at once. Rejects with a `MissionControlError` when Mission Control refuses, or with a network error when it can't be reached. */
  postNote(props: {
    artifactId: string;
    version: number;
    body: string;
  }): Promise<ArtifactComment>;
}

/** Calls Mission Control's `GET` and `POST /api/artifacts/:artifactId/comments` with credentials. */
export class HttpArtifactComments
  implements ArtifactCommentReads, ArtifactCommentWrites
{
  private readonly endpoint: MissionControlEndpoint;
  private readonly fetcher: typeof fetch;
  private readonly timeoutMs: number;

  constructor(props: HttpArtifactCommentsProps) {
    const valid = httpArtifactCommentsPropsSchema.parse(props);
    this.endpoint = new MissionControlEndpoint({ baseUrl: valid.baseUrl });
    this.fetcher = valid.fetch;
    this.timeoutMs = valid.timeoutMs;
  }

  async list(props: { artifactId: string }): Promise<ArtifactComment[]> {
    const path = HttpArtifactComments.pathOf(props.artifactId);
    const response = await this.fetcher(this.endpoint.url(path), {
      credentials: 'include',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    const read = await this.endpoint.read({
      path,
      response,
      schema: artifactCommentsSchema,
    });
    return read.comments;
  }

  async postNote(props: {
    artifactId: string;
    version: number;
    body: string;
  }): Promise<ArtifactComment> {
    const path = HttpArtifactComments.pathOf(props.artifactId);
    const response = await this.fetcher(this.endpoint.url(path), {
      method: 'POST',
      credentials: 'include',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ version: props.version, body: props.body }),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    return this.endpoint.read({
      path,
      response,
      schema: artifactCommentSchema,
    });
  }

  /** For the page: global `fetch`, which sends the Mission Control session cookie. */
  static inBrowser(props: { baseUrl: string }): HttpArtifactComments {
    return new HttpArtifactComments({
      baseUrl: props.baseUrl,
      fetch: (input, init) => fetch(input, init),
    });
  }

  private static pathOf(artifactId: string): string {
    return `api/artifacts/${encodeURIComponent(artifactId)}/comments`;
  }
}
