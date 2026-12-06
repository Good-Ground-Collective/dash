import { z } from 'zod';

/** The session whose Needs you question the `waiting` mission is about. */
export const missionSessionId = 'a3f9c2d1-7b4e-4c58-9d20-5e1f8b6a0c47';

/** The epic the stub's mission runs over. */
export const missionEpicId = 'E_passkeys';

const scenarioSchema = z.enum(['none', 'running', 'waiting', 'complete']);

interface MissionStubReply {
  status: number;
  body: object;
}

type MissionScenario = z.infer<typeof scenarioSchema>;

type StubTicketStatus = 'todo' | 'in-progress' | 'in-review' | 'done';

interface StubMissionItem {
  ticket: {
    id: string;
    title: string;
    status: StubTicketStatus;
    epicId: string;
  };
  wave: number;
  action: string;
  pr: {
    number: number;
    url: string;
    state: string;
    isDraft: boolean;
    headSha: string;
    baseRefName: string;
  } | null;
  reasons: { code: string; detail: string }[];
}

interface StubMissionBuckets {
  startable: StubMissionItem[];
  inFlight: StubMissionItem[];
  mergeable: StubMissionItem[];
  awaitingHuman: StubMissionItem[];
  blocked: StubMissionItem[];
  done: StubMissionItem[];
}

const epic = { id: '41', title: 'Sync queue' };

/**
 * The mission `ObjectivesStub` serves over the Sign-in with passkeys epic. `POST /objectives/__stub/mission?name=`
 * picks `none`, `running`, `waiting` (a held pull request waits on you, with the wave boundary question open from
 * its session) or `complete`, `POST /objectives/__stub/mission-updated` publishes the `mission.updated` live event,
 * `POST /objectives/:id/mission/stop` queues a stop like Mission Control, `POST /objectives/__stub/mission-stop-delivered` marks it delivered, and `POST /objectives/__stub/mission-stop-expired` marks it expired.
 */
export class ObjectivesMissionStub {
  private scenario: MissionScenario = 'none';
  private stop: {
    id: string;
    requestedAt: string;
    deliveredAt: string | null;
    expiredAt: string | null;
  } | null = null;

  reset(): void {
    this.scenario = 'none';
    this.stop = null;
  }

  /** The stub's answer when `url` is a mission hook, or a mission read by a signed-in person, `null` for any other. */
  answer(props: {
    url: URL;
    signedIn: boolean;
    publish: (frame: { type: string; data: object }) => void;
  }): MissionStubReply | null {
    const { url } = props;
    if (url.pathname === '/objectives/__stub/mission') {
      this.scenario = scenarioSchema.parse(url.searchParams.get('name'));
      this.stop = null;
      return { status: 200, body: { scenario: this.scenario } };
    }
    if (url.pathname === '/objectives/__stub/mission-updated') {
      props.publish({
        type: 'mission.updated',
        data: { repository: 'orchard/sync', kind: 'epic', id: epic.id },
      });
      return { status: 200, body: { published: true } };
    }
    if (url.pathname === '/objectives/__stub/mission-stop-delivered') {
      if (this.stop !== null) {
        this.stop.deliveredAt = new Date().toISOString();
      }
      return { status: 200, body: { delivered: this.stop !== null } };
    }
    if (url.pathname === '/objectives/__stub/mission-stop-expired') {
      if (this.stop !== null) {
        this.stop.expiredAt = new Date().toISOString();
      }
      return { status: 200, body: { expired: this.stop !== null } };
    }
    const stop = /^\/objectives\/(?<id>[^/]+)\/mission\/stop$/u.exec(
      url.pathname,
    );
    if (stop?.groups?.['id'] !== undefined && props.signedIn) {
      return this.requestStop(stop.groups['id']);
    }
    const read = /^\/objectives\/(?<id>[^/]+)\/mission$/u.exec(url.pathname);
    if (read?.groups?.['id'] === undefined || !props.signedIn) return null;
    return {
      status: 200,
      body: {
        mission: read.groups['id'] === missionEpicId ? this.mission() : null,
      },
    };
  }

  private requestStop(id: string): MissionStubReply {
    if (id !== missionEpicId || this.scenario === 'none') {
      return { status: 404, body: { code: 'MISSION_NOT_FOUND' } };
    }
    if (this.scenario === 'complete') {
      return { status: 409, body: { code: 'MISSION_COMPLETE' } };
    }
    this.stop ??= {
      id: crypto.randomUUID(),
      requestedAt: new Date().toISOString(),
      deliveredAt: null,
      expiredAt: null,
    };
    return {
      status: 202,
      body: { stop: { id: this.stop.id, requestedAt: this.stop.requestedAt } },
    };
  }

  private mission() {
    if (this.scenario === 'none') return null;
    const buckets = ObjectivesMissionStub.buckets(this.scenario);
    const complete = this.scenario === 'complete';
    return {
      sessionId: missionSessionId,
      harness: 'claude-code',
      repository: 'orchard/sync',
      reportedAt: new Date(Date.now() - 60_000).toISOString(),
      stop:
        this.stop === null
          ? null
          : {
              requestedAt: this.stop.requestedAt,
              deliveredAt: this.stop.deliveredAt,
              expiredAt: this.stop.expiredAt,
            },
      status: {
        v: 1,
        scope: { kind: 'epic', ...epic },
        epicInFlight: complete ? null : epic.id,
        complete,
        next: ObjectivesMissionStub.next(this.scenario),
        counts: {
          startable: buckets.startable.length,
          inFlight: buckets.inFlight.length,
          mergeable: buckets.mergeable.length,
          awaitingHuman: buckets.awaitingHuman.length,
          blocked: buckets.blocked.length,
          done: buckets.done.length,
        },
        ...buckets,
        cycles: [],
        crossEpicEdges: [],
        warnings: [],
      },
    };
  }

  private static next(scenario: MissionScenario): string[] {
    if (scenario === 'running') return ['merge', 'remediate', 'start'];
    if (scenario === 'waiting') return [];
    return [];
  }

  private static buckets(scenario: MissionScenario): StubMissionBuckets {
    const none: StubMissionBuckets = {
      startable: [],
      inFlight: [],
      mergeable: [],
      awaitingHuman: [],
      blocked: [],
      done: ObjectivesMissionStub.doneItems(),
    };
    if (scenario === 'complete') return none;
    const waiting = {
      ...none,
      awaitingHuman: [ObjectivesMissionStub.heldItem()],
      blocked: [ObjectivesMissionStub.blockedItem()],
    };
    if (scenario === 'waiting') return waiting;
    return { ...waiting, ...ObjectivesMissionStub.workingItems() };
  }

  private static workingItems(): Pick<
    StubMissionBuckets,
    'startable' | 'inFlight' | 'mergeable'
  > {
    return {
      startable: [
        ObjectivesMissionStub.item({
          id: '47',
          title: 'Retry failed uploads with backoff',
          wave: 1,
          action: 'start',
          reasons: [
            { code: 'ready-to-start', detail: 'Every blocker is done.' },
          ],
        }),
      ],
      inFlight: [
        ObjectivesMissionStub.item({
          id: '46',
          title: 'Show pending changes in the banner',
          wave: 1,
          status: 'in-review',
          action: 'remediate',
          pr: 65,
          draft: true,
          reasons: [{ code: 'checks-failed', detail: 'The lint job failed.' }],
        }),
      ],
      mergeable: [
        ObjectivesMissionStub.item({
          id: '44',
          title: 'Persist the queue across restarts',
          wave: 1,
          status: 'in-review',
          action: 'merge',
          pr: 63,
          reasons: [{ code: 'policy-ready', detail: 'Approved and green.' }],
        }),
      ],
    };
  }

  private static heldItem(): StubMissionItem {
    return ObjectivesMissionStub.item({
      id: '45',
      title: 'Conflict rules for offline edits',
      wave: 1,
      status: 'in-review',
      action: 'human',
      pr: 64,
      reasons: [
        { code: 'verdict-not-approved', detail: 'A person has to pick.' },
      ],
    });
  }

  private static blockedItem(): StubMissionItem {
    return ObjectivesMissionStub.item({
      id: '48',
      title: 'Drain the queue on reconnect',
      wave: 2,
      reasons: [{ code: 'waiting-on-blocker', detail: 'Waiting on 47.' }],
    });
  }

  private static doneItems(): StubMissionItem[] {
    return [
      ObjectivesMissionStub.item({
        id: '40',
        title: 'Spike: local store choice',
        wave: 0,
        status: 'done',
        pr: 58,
        state: 'merged',
      }),
      ObjectivesMissionStub.item({
        id: '42',
        title: 'Queue table and migrations',
        wave: 0,
        status: 'done',
        pr: 59,
        state: 'merged',
      }),
    ];
  }

  private static item(props: {
    id: string;
    title: string;
    wave: number;
    status?: StubTicketStatus;
    action?: string;
    pr?: number;
    state?: string;
    draft?: boolean;
    reasons?: { code: string; detail: string }[];
  }): StubMissionItem {
    return {
      ticket: {
        id: props.id,
        title: props.title,
        status: props.status ?? 'todo',
        epicId: epic.id,
      },
      wave: props.wave,
      action: props.action ?? 'none',
      pr:
        props.pr === undefined
          ? null
          : {
              number: props.pr,
              url: `https://github.com/orchard/sync/pull/${String(props.pr)}`,
              state: props.state ?? 'open',
              isDraft: props.draft ?? false,
              headSha: 'abc123def4567890abc123def4567890abc12345',
              baseRefName: 'main',
            },
      reasons: props.reasons ?? [],
    };
  }
}
