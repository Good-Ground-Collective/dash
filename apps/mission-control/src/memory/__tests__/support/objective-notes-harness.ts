import { z } from 'zod';

import {
  harnessWebOrigin,
  ServiceAccountHarness,
} from '#src/auth/__tests__/support/service-account-harness.ts';
import type { LiveEvent } from '#src/live/contracts/live-event.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import { InMemoryPersonNames } from '#src/auth/__tests__/support/people/in-memory-person-names.ts';
import { InMemoryMissionNoteMarks } from '#src/memory/__tests__/support/in-memory-mission-note-marks.ts';
import { InMemoryMissionNotes } from '#src/memory/__tests__/support/in-memory-mission-notes.ts';
import { MissionNoteFixtures } from '#src/memory/__tests__/support/mission-note-fixtures.ts';
import type {
  MissionNoteDraft,
  MissionNoteRecord,
} from '#src/memory/contracts/mission-note.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { TrackedEpics } from '#src/memory/__tests__/support/tracked-epics.ts';
import { MemoryModule } from '#src/memory/module.ts';
import { InMemoryObjectiveRecords } from '#src/objectives/__tests__/support/in-memory-objectives.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { HttpServer } from '#src/platform/exposures/http/http-server.ts';

/** The status code and JSON body of an answer from Mission Control; `body` is `null` when it had none. */
export interface NotesHttpAnswer {
  statusCode: number;
  body: unknown;
}

const objectiveNotesHarnessPropsSchema = z.object({
  accounts: z.instanceof(ServiceAccountHarness),
  notes: z.instanceof(InMemoryMissionNotes),
  marks: z.instanceof(InMemoryMissionNoteMarks),
  records: z.instanceof(InMemoryObjectiveRecords),
  published: z.custom<LiveEvent[]>((value) => Array.isArray(value)),
  app: z.custom<ZodFastifyInstance>(),
  cookie: z.string().min(1),
});

/** Mission Control with auth and the notes module over in-memory records, a signed-in owner who tracks one epic, and the live events it published. */
export class ObjectiveNotesHarness {
  readonly accounts: ServiceAccountHarness;
  readonly notes: InMemoryMissionNotes;
  readonly marks: InMemoryMissionNoteMarks;
  readonly records: InMemoryObjectiveRecords;
  readonly published: LiveEvent[];
  readonly app: ZodFastifyInstance;
  readonly cookie: string;

  private constructor(props: z.input<typeof objectiveNotesHarnessPropsSchema>) {
    const parsed = objectiveNotesHarnessPropsSchema.parse(props);
    this.accounts = parsed.accounts;
    this.notes = parsed.notes;
    this.marks = parsed.marks;
    this.records = parsed.records;
    this.published = parsed.published;
    this.app = parsed.app;
    this.cookie = parsed.cookie;
  }

  /** The signed-in person who tracks the epic. */
  ownerId(): string {
    return this.accounts.personIdOf({ email: 'ada@example.com' });
  }

  /** Tracks an epic for the owner, or for `connectedBy`; it is `epicNode` unless `nodeId` says otherwise. */
  async trackEpic(
    props: {
      connectedBy?: string;
      nodeId?: string;
      workspaceId?: string;
    } = {},
  ): Promise<void> {
    const tracked = {
      records: this.records,
      connectedBy: props.connectedBy ?? this.ownerId(),
      workspaceId: props.workspaceId ?? foundingWorkspaceId,
    };
    await TrackedEpics.add(
      props.nodeId === undefined
        ? tracked
        : { ...tracked, nodeId: props.nodeId },
    );
  }

  /** Stores a note of `kind` the owner wrote, filed under the tracked epic in the founding workspace, with `changes` laid over. */
  async seed(
    kind: MissionNoteDraft['kind'],
    changes: Partial<MissionNoteDraft> = {},
  ): Promise<MissionNoteRecord> {
    const stored = await this.notes.store(
      MissionNoteFixtures.draft(kind, {
        ownerUserId: this.ownerId(),
        ...changes,
      }),
    );
    if (stored.kind !== 'created') {
      throw new Error(`The note was ${stored.kind}`);
    }
    return stored.note;
  }

  /** Sends a request from the web origin, signed in with `cookie` unless it is `null`, with `headers` laid over. */
  async request(props: {
    method: 'GET' | 'PATCH' | 'DELETE' | 'POST';
    url: string;
    payload?: object;
    cookie?: string | null;
    headers?: Record<string, string>;
  }): Promise<NotesHttpAnswer> {
    const cookie = props.cookie === undefined ? this.cookie : props.cookie;
    const response = await this.app.inject({
      method: props.method,
      url: props.url,
      headers: {
        origin: harnessWebOrigin,
        cookie: cookie ?? '',
        ...props.headers,
      },
      payload: props.payload ?? '',
    });
    return {
      statusCode: response.statusCode,
      body: response.body === '' ? null : response.json(),
    };
  }

  /** The events of `type` published so far. */
  eventsOf(type: string): LiveEvent[] {
    return this.published.filter((event) => event.type === type);
  }

  async stop(): Promise<void> {
    await this.app.close();
  }

  static async start(): Promise<ObjectiveNotesHarness> {
    const accounts = new ServiceAccountHarness();
    const notes = new InMemoryMissionNotes();
    const marks = new InMemoryMissionNoteMarks();
    const records = new InMemoryObjectiveRecords();
    const published: LiveEvent[] = [];
    const liveEvents = new InProcessLiveEvents();
    liveEvents.subscribe((event) => published.push(event));

    const app = await new HttpServer({
      config: {
        corsOrigins: [harnessWebOrigin],
        environment: 'test',
        logLevel: 'silent',
      },
      modules: [
        accounts.auth,
        new MemoryModule({
          authentication: accounts.auth.agentAuthentication,
          notes,
          marks,
          principals: accounts.repository,
          objectives: records,
          identity: accounts.auth.identity,
          workspaces: accounts.workspaces,
          people: new InMemoryPersonNames({ users: accounts.tables.user }),
          liveEvents,
        }),
      ],
    }).build();
    return new ObjectiveNotesHarness({
      accounts,
      notes,
      marks,
      records,
      published,
      app,
      cookie: await accounts.signIn(),
    });
  }
}
