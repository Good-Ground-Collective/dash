import { z } from 'zod';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import {
  jsonTextSchema,
  MissionControlEndpoint,
} from '#lib/api/mission-control-endpoint.ts';
import { MissionAlreadyRunningError } from '#lib/api/objective-missions/mission-already-running-error.ts';
import {
  missionAlreadyRunningSchema,
  type MissionReadiness,
  missionReadinessSchema,
  type MissionStartRequest,
  type PreparationChat,
  preparationChatSchema,
  type PreparationStartRequest,
  type StartedMission,
  startedMissionSchema,
} from '#lib/api/objective-missions/objective-mission-contracts.ts';

export const httpObjectiveMissionStartsPropsSchema = z.object({
  baseUrl: missionControlBaseUrlSchema,
  fetch: z.custom<typeof fetch>((value) => value instanceof Function),
  timeoutMs: z
    .number()
    .int()
    .positive()
    .default(10_000)
    .describe(
      'Each readiness check has five seconds to answer, so a read outlasts them.',
    ),
});

export type HttpObjectiveMissionStartsProps = z.input<
  typeof httpObjectiveMissionStartsPropsSchema
>;

/** What a readiness check is asked about. Mission Control picks a bench or token left out. */
export interface MissionReadinessQuery {
  agentId: string;
  benchId?: string | undefined;
  claudeTokenId?: string | undefined;
  /** Judged by the GitHub check where the objective has no repository of its own. */
  repository?: string | undefined;
  ticketsInFlight: number;
}

/** Starting a mission or a preparation chat on an initiative or epic. Failures are `MissionControlError`s. */
export interface ObjectiveMissionStarts {
  missionReadiness(props: {
    id: string;
    query: MissionReadinessQuery;
  }): Promise<MissionReadiness>;
  /** Rejects with `MissionAlreadyRunningError` while the workspace has an unended mission there, whoever started it. */
  startMission(props: {
    id: string;
    request: MissionStartRequest;
  }): Promise<StartedMission>;
  /** Starts a preparation chat, or answers with the objective's open one. */
  prepare(props: {
    id: string;
    request: PreparationStartRequest;
  }): Promise<PreparationChat>;
}

/** Calls Mission Control's mission readiness, start and prepare routes with credentials. */
export class HttpObjectiveMissionStarts implements ObjectiveMissionStarts {
  private readonly endpoint: MissionControlEndpoint;
  private readonly fetcher: typeof fetch;
  private readonly timeoutMs: number;

  constructor(props: HttpObjectiveMissionStartsProps) {
    const valid = httpObjectiveMissionStartsPropsSchema.parse(props);
    this.endpoint = new MissionControlEndpoint({ baseUrl: valid.baseUrl });
    this.fetcher = valid.fetch;
    this.timeoutMs = valid.timeoutMs;
  }

  async missionReadiness(props: {
    id: string;
    query: MissionReadinessQuery;
  }): Promise<MissionReadiness> {
    const path = `objectives/${encodeURIComponent(props.id)}/mission/readiness`;
    const url = this.endpoint.url(path);
    for (const [name, value] of Object.entries(props.query)) {
      if (value !== undefined) url.searchParams.set(name, String(value));
    }

    const response = await this.fetcher(url, {
      credentials: 'include',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(this.timeoutMs),
    });

    return this.endpoint.read({
      path,
      response,
      schema: missionReadinessSchema,
    });
  }

  async startMission(props: {
    id: string;
    request: MissionStartRequest;
  }): Promise<StartedMission> {
    const path = `objectives/${encodeURIComponent(props.id)}/mission/start`;
    const response = await this.post({ path, body: props.request });
    const running = await this.runningThreadId(response);
    if (running !== null) {
      throw new MissionAlreadyRunningError({ path, threadId: running });
    }
    return this.endpoint.read({
      path,
      response,
      schema: startedMissionSchema,
    });
  }

  async prepare(props: {
    id: string;
    request: PreparationStartRequest;
  }): Promise<PreparationChat> {
    const path = `objectives/${encodeURIComponent(props.id)}/mission/prepare`;
    const response = await this.post({ path, body: props.request });
    return this.endpoint.read({
      path,
      response,
      schema: preparationChatSchema,
    });
  }

  private post(props: { path: string; body: object }): Promise<Response> {
    return this.fetcher(this.endpoint.url(props.path), {
      method: 'POST',
      credentials: 'include',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
      },
      body: JSON.stringify(props.body),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
  }

  /** The running mission's chat that a 409 names. Reads a copy, leaving the body to be read. */
  private async runningThreadId(response: Response): Promise<string | null> {
    if (response.status !== 409) return null;
    const running = jsonTextSchema
      .pipe(missionAlreadyRunningSchema)
      .safeParse(await response.clone().text());
    return running.success ? running.data.threadId : null;
  }

  /** For the page: global `fetch`, which sends the Mission Control session cookie. */
  static inBrowser(props: { baseUrl: string }): HttpObjectiveMissionStarts {
    return new HttpObjectiveMissionStarts({
      baseUrl: props.baseUrl,
      fetch: (input, init) => fetch(input, init),
    });
  }
}
