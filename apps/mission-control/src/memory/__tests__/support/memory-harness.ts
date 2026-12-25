import { WorkspaceSwitch } from '#src/auth/__tests__/support/workspaces/workspace-switch.ts';
import { z } from 'zod';

import {
  harnessWebOrigin,
  ServiceAccountHarness,
} from '#src/auth/__tests__/support/service-account-harness.ts';
import type { NewServiceAccount } from '#src/auth/contracts/service-account.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { ServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import type { MissionNoteDraft } from '#src/memory/contracts/mission-note.ts';
import { InMemoryMissionNoteMarks } from '#src/memory/__tests__/support/in-memory-mission-note-marks.ts';
import { InMemoryMissionNotes } from '#src/memory/__tests__/support/in-memory-mission-notes.ts';
import { MissionNoteFixtures } from '#src/memory/__tests__/support/mission-note-fixtures.ts';
import { MemoryModule } from '#src/memory/module.ts';
import { InMemoryObjectiveRecords } from '#src/objectives/__tests__/support/in-memory-objectives.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { HttpServer } from '#src/platform/exposures/http/http-server.ts';

/** What Mission Control answered. */
export interface MemoryResponse {
  statusCode: number;
  etag: string | undefined;
  body: unknown;
}

/** Mission Control with the memory module over in-memory notes and objectives, and a signed-in owner. */
export class MemoryHarness {
  readonly accounts: ServiceAccountHarness;
  readonly notes: InMemoryMissionNotes;
  readonly records: InMemoryObjectiveRecords;
  private readonly app: ZodFastifyInstance;
  private readonly cookie: string;

  private constructor(props: {
    accounts: ServiceAccountHarness;
    notes: InMemoryMissionNotes;
    records: InMemoryObjectiveRecords;
    app: ZodFastifyInstance;
    cookie: string;
  }) {
    this.accounts = props.accounts;
    this.notes = props.notes;
    this.records = props.records;
    this.app = props.app;
    this.cookie = props.cookie;
  }

  /** Creates a service account for the signed-in owner and answers the `authorization` header of its key. */
  async keyFor(account: NewServiceAccount): Promise<string> {
    const created = await this.accounts.createAccount({
      cookie: this.cookie,
      account,
    });
    return `Bearer ${created.apiKey.secret}`;
  }

  /** Moves the owner to a new workspace and creates a service account there, answering the workspace and the `authorization` header of the account's key. */
  async keyElsewhereFor(
    account: NewServiceAccount,
  ): Promise<{ workspaceId: string; authorization: string }> {
    const workspaceId = await WorkspaceSwitch.toNew({
      accounts: this.accounts,
      userId: this.ownerId(),
      cookie: this.cookie,
    });
    return {
      workspaceId,
      authorization: await this.keyFor(account),
    };
  }

  /** The signed-in person who owns the keys `keyFor` creates. */
  ownerId(): string {
    return this.accounts.personIdOf({ email: 'ada@example.com' });
  }

  /** Gets the recall set at `query` with `authorization`, and `ifNoneMatch` when given. */
  async recall(props: {
    reporterName: string;
    authorization: string;
    query: string;
    ifNoneMatch?: string;
  }): Promise<MemoryResponse> {
    const response = await this.app.inject({
      method: 'GET',
      url: `/api/agents/${props.reporterName}/missions/memory?${props.query}`,
      headers: {
        authorization: props.authorization,
        'if-none-match': props.ifNoneMatch ?? '',
      },
    });
    return {
      statusCode: response.statusCode,
      etag: z.string().optional().parse(response.headers['etag']),
      body: response.body === '' ? null : z.json().parse(response.json()),
    };
  }

  /** Files a note of `kind` for the signed-in owner under `example/widgets` epic 979. */
  async keepNote(kind: 'decision' | 'handoff'): Promise<MissionNoteDraft> {
    const draft = MissionNoteFixtures.draft(kind, {
      ownerUserId: this.ownerId(),
    });
    await this.notes.store(draft);
    return draft;
  }

  async stop(): Promise<void> {
    await this.app.close();
  }

  /** Starts the harness, with `principals` in place of the accounts' own when the route should find no person for a key. */
  static async start(
    props: { principals?: Pick<ServicePrincipalRepository, 'find'> } = {},
  ): Promise<MemoryHarness> {
    const accounts = new ServiceAccountHarness();
    const notes = new InMemoryMissionNotes();
    const records = new InMemoryObjectiveRecords();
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
          marks: new InMemoryMissionNoteMarks(),
          objectives: records,
          principals: props.principals ?? accounts.repository,
          identity: accounts.auth.identity,
          workspaces: accounts.workspaces,
          liveEvents: new InProcessLiveEvents(),
        }),
      ],
    }).build();
    const cookie = await accounts.signIn();
    return new MemoryHarness({ accounts, notes, records, app, cookie });
  }
}
