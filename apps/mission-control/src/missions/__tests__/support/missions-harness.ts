import { randomUUID } from 'node:crypto';

import type { MissionStatus } from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import {
  harnessWebOrigin,
  ServiceAccountHarness,
} from '#src/auth/__tests__/support/service-account-harness.ts';
import type { NewServiceAccount } from '#src/auth/contracts/service-account.ts';
import type { LiveEvent } from '#src/live/contracts/live-event.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import { FailingLiveEvents } from '#src/live/__tests__/support/failing-live-events.ts';
import { InMemoryMissionNoteMarks } from '#src/memory/__tests__/support/in-memory-mission-note-marks.ts';
import { ObjectivesFixtures } from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { InMemoryObjectiveRecords } from '#src/objectives/__tests__/support/in-memory-objectives.ts';
import {
  missionIds,
  MissionStatusFixtures,
} from '#src/missions/__tests__/support/mission-status-fixtures.ts';
import { InMemoryMissionStatuses } from '#src/missions/__tests__/support/in-memory-mission-statuses.ts';
import { TestClock } from '#src/missions/__tests__/support/test-clock.ts';
import { InMemoryMissionStops } from '#src/missions/__tests__/support/in-memory-mission-stops.ts';
import {
  type MissionStopRequestResponse,
  missionStopRequestResponseSchema,
} from '#src/missions/contracts/mission-stop.ts';
import { MarkedMissionResumes } from '#src/memory/services/mission-resumes/mission-resumes.ts';
import { MissionsModule } from '#src/missions/module.ts';
import type { MissionTaskStops } from '#src/tasks/missions/services/mission-controls/mission-controls.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { HttpServer } from '#src/platform/exposures/http/http-server.ts';

const responseBodySchema = z.record(z.string(), z.json());

const missionsHarnessPropsSchema = z.object({
  accounts: z.instanceof(ServiceAccountHarness),
  statuses: z.instanceof(InMemoryMissionStatuses),
  marks: z.instanceof(InMemoryMissionNoteMarks),
  stops: z.instanceof(InMemoryMissionStops),
  clock: z.instanceof(TestClock),
  records: z.instanceof(InMemoryObjectiveRecords),
  published: z.custom<LiveEvent[]>((value) => Array.isArray(value)),
  app: z.custom<ZodFastifyInstance>(),
  cookie: z.string().min(1),
});

/** A JSON answer from Mission Control. */
export interface MissionReportResponse {
  statusCode: number;
  body: z.infer<typeof responseBodySchema>;
}

/** Mission Control with auth and missions over in-memory records, a signed-in owner, and the live events it published. */
export class MissionsHarness {
  readonly accounts: ServiceAccountHarness;
  readonly statuses: InMemoryMissionStatuses;
  readonly marks: InMemoryMissionNoteMarks;
  readonly stops: InMemoryMissionStops;
  /** The clock stop expiry is judged by; it starts at the real time. */
  readonly clock: TestClock;
  readonly records: InMemoryObjectiveRecords;
  readonly published: LiveEvent[];
  readonly app: ZodFastifyInstance;
  readonly cookie: string;

  private constructor(props: z.input<typeof missionsHarnessPropsSchema>) {
    const parsed = missionsHarnessPropsSchema.parse(props);
    this.accounts = parsed.accounts;
    this.statuses = parsed.statuses;
    this.marks = parsed.marks;
    this.stops = parsed.stops;
    this.clock = parsed.clock;
    this.records = parsed.records;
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

  /** Adds a connection `connectedBy` made, by default the signed-in owner, that has read these objectives: `initiatives` and `epics` map a tracker node id to its URL. */
  async trackObjectives(props: {
    provider: string;
    initiatives?: { nodeId: string; url: string }[];
    epics?: { nodeId: string; url: string }[];
    connectedBy?: string;
  }): Promise<void> {
    const connectionId = randomUUID();
    this.records.add(
      ObjectivesFixtures.target({
        connectionId,
        provider: props.provider,
        connectedBy: props.connectedBy ?? this.ownerId(),
      }),
    );
    const record = (nodeId: string, url: string) => ({
      nodeId,
      title: `Objective ${nodeId}`,
      url,
      state: 'open' as const,
      statusName: 'Open',
      stage: 'todo' as const,
      priority: null,
      lastActivityAt: '2026-12-01T00:00:00Z',
      dueDate: null,
    });
    await this.records.replace({
      connectionId,
      records: {
        ...InMemoryObjectiveRecords.empty(),
        initiatives: (props.initiatives ?? []).map(({ nodeId, url }) =>
          record(nodeId, url),
        ),
        epics: (props.epics ?? []).map(({ nodeId, url }) =>
          record(nodeId, url),
        ),
      },
      truncated: false,
      droppedKeys: [],
      syncedAt: new Date('2026-12-01T00:00:00Z'),
    });
  }

  /** Keeps a snapshot as `ownerUserId`, by default the signed-in owner, would have reported it. */
  async keepStatus(props: {
    changes?: Parameters<typeof MissionStatusFixtures.message>[0];
    ownerUserId?: string;
  }): Promise<MissionStatus> {
    const message = MissionStatusFixtures.message(props.changes);
    await this.statuses.upsert({
      ownerUserId: props.ownerUserId ?? this.ownerId(),
      principalId: missionIds.deskBench,
      message,
    });
    return message;
  }

  /** Gets `/objectives/:id/mission`, signed in with `cookie` unless it is `null`. */
  async objectiveMission(props: {
    id: string;
    cookie?: string | null;
  }): Promise<MissionReportResponse> {
    const cookie = props.cookie === undefined ? this.cookie : props.cookie;
    const response = await this.app.inject({
      method: 'GET',
      url: `/objectives/${props.id}/mission`,
      headers: cookie === null ? {} : { cookie },
    });
    return {
      statusCode: response.statusCode,
      body: responseBodySchema.parse(response.json()),
    };
  }

  /** Posts to `/objectives/:id/mission/stop` from the web origin, signed in with `cookie` unless it is `null`, with `headers` laid over. */
  async requestStop(props: {
    id: string;
    cookie?: string | null;
    headers?: Record<string, string>;
  }): Promise<MissionReportResponse> {
    const cookie = props.cookie === undefined ? this.cookie : props.cookie;
    const headers =
      cookie === null
        ? { origin: harnessWebOrigin }
        : { origin: harnessWebOrigin, cookie };
    const response = await this.app.inject({
      method: 'POST',
      url: `/objectives/${props.id}/mission/stop`,
      headers: { ...headers, ...props.headers },
    });
    return {
      statusCode: response.statusCode,
      body: responseBodySchema.parse(response.json()),
    };
  }

  /** Reports a snapshot for `example/widgets` epic 662 through the route with `authorization`, as bench `studio-mac`; with `complete`, the mission is complete. */
  async reportMission(props: {
    authorization: string;
    complete?: boolean;
  }): Promise<void> {
    const message = MissionStatusFixtures.message();
    message.payload.status.complete = props.complete ?? false;
    const response = await this.report({
      reporterName: 'studio-mac',
      authorization: props.authorization,
      body: message,
    });
    if (response.statusCode !== 200) {
      throw new Error(`The report answered ${String(response.statusCode)}`);
    }
  }

  /** Gets `/api/agents/:reporterName/mailbox/stops` with `authorization`. */
  async fetchStops(props: {
    reporterName: string;
    authorization: string;
  }): Promise<MissionReportResponse> {
    const response = await this.app.inject({
      method: 'GET',
      url: `/api/agents/${props.reporterName}/mailbox/stops`,
      headers: { authorization: props.authorization },
    });
    return {
      statusCode: response.statusCode,
      body: responseBodySchema.parse(response.json()),
    };
  }

  /** Posts `stopIds` to `/api/agents/:reporterName/mailbox/stops/ack` with `authorization`. */
  async acknowledgeStops(props: {
    reporterName: string;
    authorization: string;
    stopIds: string[];
  }): Promise<MissionReportResponse> {
    const response = await this.app.inject({
      method: 'POST',
      url: `/api/agents/${props.reporterName}/mailbox/stops/ack`,
      headers: {
        'content-type': 'application/json',
        authorization: props.authorization,
      },
      payload: JSON.stringify({ stopIds: props.stopIds }),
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

  /** The stop a `requestStop` answer carries. */
  static stopOf(
    response: MissionReportResponse,
  ): MissionStopRequestResponse['stop'] {
    return missionStopRequestResponseSchema.parse(response.body).stop;
  }

  /** Starts Mission Control; with `failingLiveEvents`, every publish throws. */
  static async start(
    props: {
      failingLiveEvents?: boolean;
      missionTasks?: MissionTaskStops;
    } = {},
  ): Promise<MissionsHarness> {
    const accounts = new ServiceAccountHarness();
    const statuses = new InMemoryMissionStatuses();
    const marks = new InMemoryMissionNoteMarks();
    const clock = new TestClock();
    const stops = new InMemoryMissionStops({ now: () => clock.now() });
    const records = new InMemoryObjectiveRecords();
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
          identity: accounts.auth.identity,
          statuses,
          resumes: new MarkedMissionResumes({ marks }),
          stops,
          objectives: records,
          principals: accounts.repository,
          liveEvents,
          missionTasks: props.missionTasks ?? {
            stopForObjective: async () => null,
          },
        }),
      ],
    }).build();
    return new MissionsHarness({
      accounts,
      statuses,
      marks,
      stops,
      clock,
      records,
      published,
      app,
      cookie: await accounts.signIn(),
    });
  }
}
