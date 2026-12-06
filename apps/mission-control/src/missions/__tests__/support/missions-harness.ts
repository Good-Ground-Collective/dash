import { z } from 'zod';

import {
  harnessWebOrigin,
  ServiceAccountHarness,
} from '#src/auth/__tests__/support/service-account-harness.ts';
import type { NewServiceAccount } from '#src/auth/contracts/service-account.ts';
import type { LiveEvent } from '#src/live/contracts/live-event.ts';
import {
  InProcessLiveEvents,
  type LiveEvents,
} from '#src/live/services/live-events/live-events.ts';
import { InMemoryMissionStatuses } from '#src/missions/__tests__/support/in-memory-mission-statuses.ts';
import { MissionsModule } from '#src/missions/module.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { HttpServer } from '#src/platform/exposures/http/http-server.ts';

const responseBodySchema = z.record(z.string(), z.json());

const missionsHarnessPropsSchema = z.object({
  accounts: z.instanceof(ServiceAccountHarness),
  statuses: z.instanceof(InMemoryMissionStatuses),
  published: z.custom<LiveEvent[]>((value) => Array.isArray(value)),
  app: z.custom<ZodFastifyInstance>(),
  cookie: z.string().min(1),
});

/** A JSON answer from Mission Control. */
export interface MissionReportResponse {
  statusCode: number;
  body: z.infer<typeof responseBodySchema>;
}

class LiveStreamDownError extends Error {
  override name = 'LiveStreamDownError';
}

/** Live events whose every publish throws, as a broken stream would, counting the attempts. */
class FailingLiveEvents implements LiveEvents {
  attempts = 0;

  publish(): void {
    this.attempts += 1;
    throw new LiveStreamDownError('The live stream is down');
  }

  subscribe(): () => void {
    return () => undefined;
  }
}

/** Mission Control with auth and missions over in-memory records, a signed-in owner, and the live events it published. */
export class MissionsHarness {
  readonly accounts: ServiceAccountHarness;
  readonly statuses: InMemoryMissionStatuses;
  readonly published: LiveEvent[];
  readonly app: ZodFastifyInstance;
  readonly cookie: string;

  private constructor(props: z.input<typeof missionsHarnessPropsSchema>) {
    const parsed = missionsHarnessPropsSchema.parse(props);
    this.accounts = parsed.accounts;
    this.statuses = parsed.statuses;
    this.published = parsed.published;
    this.app = parsed.app;
    this.cookie = parsed.cookie;
  }

  /** Creates a service account for the signed-in owner, or for the person `cookie` signs in, and answers the `authorization` header of its key. */
  async keyFor(
    account: NewServiceAccount,
    cookie = this.cookie,
  ): Promise<string> {
    const created = await this.accounts.createAccount({ cookie, account });
    return `Bearer ${created.apiKey.secret}`;
  }

  /** Posts `body` to `/api/agents/:reporterName/missions` with `authorization`. */
  async report(props: {
    reporterName: string;
    authorization: string;
    body: unknown;
  }): Promise<MissionReportResponse> {
    const response = await this.app.inject({
      method: 'POST',
      url: `/api/agents/${props.reporterName}/missions`,
      headers: {
        'content-type': 'application/json',
        authorization: props.authorization,
      },
      payload: JSON.stringify(props.body),
    });
    return {
      statusCode: response.statusCode,
      body: responseBodySchema.parse(response.json()),
    };
  }

  /** The signed-in person who owns the keys `keyFor` creates by default. */
  ownerId(): string {
    return this.accounts.personIdOf({ email: 'ada@example.com' });
  }

  /** The events of `type` published so far. */
  eventsOf(type: string): LiveEvent[] {
    return this.published.filter((event) => event.type === type);
  }

  async stop(): Promise<void> {
    await this.app.close();
  }

  /** Starts Mission Control; with `failingLiveEvents`, every publish throws. */
  static async start(
    props: { failingLiveEvents?: boolean } = {},
  ): Promise<MissionsHarness> {
    const accounts = new ServiceAccountHarness();
    const statuses = new InMemoryMissionStatuses();
    const published: LiveEvent[] = [];
    const recording = new InProcessLiveEvents();
    recording.subscribe((event) => published.push(event));
    const liveEvents =
      props.failingLiveEvents === true ? new FailingLiveEvents() : recording;

    const app = await new HttpServer({
      config: {
        corsOrigins: [harnessWebOrigin],
        environment: 'test',
        logLevel: 'silent',
      },
      modules: [
        accounts.auth,
        new MissionsModule({
          authentication: accounts.auth.agentAuthentication,
          statuses,
          principals: accounts.repository,
          liveEvents,
        }),
      ],
    }).build();
    return new MissionsHarness({
      accounts,
      statuses,
      published,
      app,
      cookie: await accounts.signIn(),
    });
  }
}
