import { z } from 'zod';
import {
  type ArtifactLibraryDetail,
  type ArtifactLibraryList,
  artifactLibraryDetailSchema,
  artifactLibraryListSchema,
} from '#lib/api/artifacts/artifact-library-contracts.ts';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { MissionControlEndpoint } from '#lib/api/mission-control-endpoint.ts';

export const httpArtifactLibraryPropsSchema = z.object({
  baseUrl: missionControlBaseUrlSchema,
  fetch: z.custom<typeof fetch>((value) => value instanceof Function),
  timeoutMs: z.number().int().positive().default(5000),
});

export type HttpArtifactLibraryProps = z.input<
  typeof httpArtifactLibraryPropsSchema
>;

/** What was published in the person's active workspace, as Mission Control lists it. */
export interface ArtifactLibraryReads {
  /** A page of artifacts, newest first. `cursor` is the `next` of the page before. Rejects with a `MissionControlError` when signed out (401) or Mission Control refuses. */
  list(props: {
    cursor?: string | undefined;
    kind?: string | undefined;
    query?: string | undefined;
    limit?: number | undefined;
    /** Only the artifacts the agent session of this task published. */
    taskId?: string | undefined;
  }): Promise<ArtifactLibraryList>;
  /** One artifact with its accepted versions. Rejects with a `MissionControlError`, 404 when it is not the active workspace's. */
  find(props: { artifactId: string }): Promise<ArtifactLibraryDetail>;
}

/** Calls Mission Control's `GET /api/artifacts` and `GET /api/artifacts/:artifactId` with credentials. */
export class HttpArtifactLibrary implements ArtifactLibraryReads {
  private readonly endpoint: MissionControlEndpoint;
  private readonly fetcher: typeof fetch;
  private readonly timeoutMs: number;

  constructor(props: HttpArtifactLibraryProps) {
    const valid = httpArtifactLibraryPropsSchema.parse(props);
    this.endpoint = new MissionControlEndpoint({ baseUrl: valid.baseUrl });
    this.fetcher = valid.fetch;
    this.timeoutMs = valid.timeoutMs;
  }

  async list(props: {
    cursor?: string | undefined;
    kind?: string | undefined;
    query?: string | undefined;
    limit?: number | undefined;
    taskId?: string | undefined;
  }): Promise<ArtifactLibraryList> {
    const search = new URLSearchParams();
    for (const [name, value] of Object.entries(props)) {
      if (value !== undefined && value !== '') search.set(name, String(value));
    }
    const text = search.toString();
    const path = text === '' ? 'api/artifacts' : `api/artifacts?${text}`;
    return this.read({ path, schema: artifactLibraryListSchema });
  }

  async find(props: { artifactId: string }): Promise<ArtifactLibraryDetail> {
    return this.read({
      path: `api/artifacts/${encodeURIComponent(props.artifactId)}`,
      schema: artifactLibraryDetailSchema,
    });
  }

  private async read<T>(props: {
    path: string;
    schema: z.ZodType<T>;
  }): Promise<T> {
    const response = await this.fetcher(this.endpoint.url(props.path), {
      credentials: 'include',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    return this.endpoint.read({ ...props, response });
  }

  /** For the page: global `fetch`, which sends the Mission Control session cookie. */
  static inBrowser(props: { baseUrl: string }): HttpArtifactLibrary {
    return new HttpArtifactLibrary({
      baseUrl: props.baseUrl,
      fetch: (input, init) => fetch(input, init),
    });
  }
}
