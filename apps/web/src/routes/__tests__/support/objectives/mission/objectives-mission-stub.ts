import { z } from 'zod';
import { MissionChatStub } from './mission-chat-stub.ts';
import {
  MissionStubItems,
  type StubMissionBuckets,
  type StubMissionItem,
} from './mission-stub-items.ts';
import { PlannedWaveStubItems } from './planned-wave-stub-items.ts';

/** The session whose Needs you question the `waiting` mission is about. */
export const missionSessionId = 'a3f9c2d1-7b4e-4c58-9d20-5e1f8b6a0c47';

/** The epic the stub's mission runs over. */
export const missionEpicId = 'E_passkeys';

/** The initiative the `initiative` scenario's mission runs over. */
export const missionInitiativeId = 'PVT_launch';

const scenarioSchema = z.enum([
  'none',
  'running',
  'stale',
  'waiting',
  'unlisted',
  'complete',
  'initiative',
  'planned',
  'initiative-planned',
  'initiative-between',
]);

interface MissionStubReply {
  status: number;
  body: object;
}

type MissionScenario = z.infer<typeof scenarioSchema>;

const epic = { id: '41', title: 'Sync queue' };

/**
 * The mission `ObjectivesStub` serves over the Sign-in with passkeys epic. `POST
 * /objectives/__stub/mission?name=` picks `none`, `running`, `stale` (the running mission, last
 * reported four minutes ago), `waiting` (a held pull request waits on you, with the wave boundary
 * question open from its session) `unlisted` (the `waiting` mission plus an item whose action Dash
 * has no words for, with a 183-character `owner/repo#n` id from another repository) or `complete`.
 * `initiative` instead runs a mission over the Public launch initiative, and the epic then has
 * none. `planned` and `initiative-planned` are the `running` and `initiative` missions with each
 * ticket's planned wave, and `initiative-between` is the `initiative` mission with no epic in
 * flight. `POST /objectives/__stub/mission-updated` publishes the `mission.updated` live event,
 * `POST /objectives/:id/mission/stop` queues a stop like Mission Control, `POST
 * /objectives/__stub/mission-stop-delivered` marks it delivered, and `POST
 * /objectives/__stub/mission-stop-expired` marks it expired.
 */
export class ObjectivesMissionStub {
  private scenario: MissionScenario = 'none';
  private readonly chats = new MissionChatStub();
  private stop: {
    id: string;
    requestedAt: string;
    deliveredAt: string | null;
    expiredAt: string | null;
  } | null = null;

  reset(): void {
    this.chats.reset();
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
    const chat = this.chats.answer(props);
    if (chat !== null) return chat;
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
        mission: this.missionFor(read.groups['id']),
        missionChat: this.chats.chatOn(read.groups['id']),
      },
    };
  }

  private missionFor(id: string) {
    const initiative = this.overInitiative();
    if (id === missionInitiativeId) return initiative ? this.mission() : null;
    return id === missionEpicId && !initiative ? this.mission() : null;
  }

  private requestStop(id: string): MissionStubReply {
    if (
      (id !== missionEpicId && id !== missionInitiativeId) ||
      this.scenario === 'none'
    ) {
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

  private overInitiative(): boolean {
    return this.scenario.startsWith('initiative');
  }

  private epicInFlight(): string | null {
    const none = ['complete', 'initiative-between'].includes(this.scenario);
    const current = this.overInitiative() ? '10' : epic.id;
    return none ? null : current;
  }

  private mission() {
    if (this.scenario === 'none') return null;
    const initiative = this.overInitiative();
    const unplanned = initiative
      ? MissionStubItems.initiative()
      : ObjectivesMissionStub.buckets(this.scenario);
    const buckets =
      this.scenario === 'planned' || this.scenario === 'initiative-planned'
        ? PlannedWaveStubItems.of(unplanned)
        : unplanned;
    const complete = this.scenario === 'complete';
    const reportAge = this.scenario === 'stale' ? 4 * 60_000 : 60_000;
    return {
      sessionId: missionSessionId,
      harness: 'claude-code',
      repository: 'orchard/sync',
      reportedAt: new Date(Date.now() - reportAge).toISOString(),
      receivedAt: new Date(Date.now() - reportAge).toISOString(),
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
        scope: initiative
          ? { kind: 'initiative', id: '1', title: 'Public launch' }
          : { kind: 'epic', ...epic },
        epicInFlight: this.epicInFlight(),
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
        run: {
          goAhead: {
            givenAt: new Date(Date.now() - 2 * 60 * 60_000).toISOString(),
            trustedLogins: [],
            baseBranch: 'main',
            bases: {},
            subset: null,
          },
          settled: [],
        },
      },
    };
  }

  private static next(scenario: MissionScenario): string[] {
    if (['running', 'stale', 'planned'].includes(scenario))
      return ['merge', 'remediate', 'start'];
    if (scenario === 'initiative' || scenario === 'initiative-planned') {
      return ['merge', 'start'];
    }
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
    if (scenario === 'unlisted') {
      return { ...waiting, inFlight: [MissionStubItems.unlisted()] };
    }
    return { ...waiting, ...ObjectivesMissionStub.workingItems() };
  }

  private static workingItems(): Pick<
    StubMissionBuckets,
    'startable' | 'inFlight' | 'mergeable'
  > {
    return {
      startable: [
        MissionStubItems.item({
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
        MissionStubItems.item({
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
        MissionStubItems.item({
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
    return MissionStubItems.item({
      id: '45',
      title: 'Conflict rules for offline edits',
      wave: 1,
      status: 'in-review',
      action: 'human',
      pr: 64,
      reasons: [
        { code: 'verdict-not-approved', detail: 'A person has to pick.' },
        { code: 'reviewer-usage-limit', detail: 'resets 07:00 UTC' },
      ],
    });
  }

  private static blockedItem(): StubMissionItem {
    return MissionStubItems.item({
      id: '48',
      title: 'Drain the queue on reconnect',
      wave: 2,
      reasons: [{ code: 'waiting-on-blocker', detail: 'Waiting on 47.' }],
    });
  }

  private static doneItems(): StubMissionItem[] {
    return [
      MissionStubItems.item({
        id: '40',
        title: 'Spike: local store choice',
        wave: 0,
        status: 'done',
        pr: 58,
        state: 'merged',
      }),
      MissionStubItems.item({
        id: '42',
        title: 'Queue table and migrations',
        wave: 0,
        status: 'done',
        pr: 59,
        state: 'merged',
      }),
    ];
  }
}
