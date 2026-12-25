import { z } from 'zod';
import { MissionChatStub } from './mission-chat-stub.ts';
import { EpicMissionStubItems } from './epic-mission-stub-items.ts';
import { MissionStubCoverage } from './mission-stub-coverage.ts';
import { MissionStubItems } from './mission-stub-items.ts';
import { PlannedWaveStubItems } from './planned-wave-stub-items.ts';
import { StandaloneMissionStubItems } from './standalone-mission-stub-items.ts';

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
  'standalone',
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
 * `initiative` instead runs a mission over the Public launch initiative, which then covers the
 * passkeys and billing epics. `standalone` runs one over the Jira epic that stands alone. `planned`
 * and `initiative-planned` are the `running` and `initiative` missions with each ticket's planned
 * wave, and `initiative-between` is the `initiative` mission with no epic in flight. `POST
 * /objectives/__stub/mission-updated` publishes the `mission.updated` live event, `POST
 * /objectives/:id/mission/stop` queues a stop like Mission Control, `POST
 * /objectives/__stub/mission-stop-delivered` marks it delivered, and `POST
 * /objectives/__stub/mission-stop-expired` marks it expired.
 */
export class ObjectivesMissionStub {
  private scenario: MissionScenario = 'none';
  private readonly chats = new MissionChatStub();
  private readonly coverage = new MissionStubCoverage({ chats: this.chats });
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
        ...this.coverage.read({
          id: read.groups['id'],
          mission: this.missionFor(read.groups['id']),
          overInitiative: this.overInitiative(),
        }),
      },
    };
  }

  /** The mission snapshot that covers `id`, a covered epic getting its initiative's. */
  private missionFor(id: string) {
    return this.runsOver(id) ? this.mission() : null;
  }

  private runsOver(id: string): boolean {
    if (this.scenario === 'standalone') {
      return id === MissionStubCoverage.STANDALONE_EPIC_ID;
    }
    if (!this.overInitiative()) return id === missionEpicId;
    return id === missionInitiativeId || MissionStubCoverage.covers(id);
  }

  private requestStop(id: string): MissionStubReply {
    if (!this.runsOver(id) || this.scenario === 'none') {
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
    const own = this.scenario === 'standalone' ? 'DL-12' : epic.id;
    const current = this.overInitiative() ? '10' : own;
    return none ? null : current;
  }

  private mission() {
    if (this.scenario === 'none') return null;
    const initiative = this.overInitiative();
    const standalone = this.scenario === 'standalone';
    const unplanned = initiative
      ? MissionStubItems.initiative()
      : standalone
        ? StandaloneMissionStubItems.of()
        : EpicMissionStubItems.of(this.scenario);
    const buckets =
      this.scenario === 'planned' || this.scenario === 'initiative-planned'
        ? PlannedWaveStubItems.of(unplanned)
        : unplanned;
    const complete = this.scenario === 'complete';
    const reportAge = this.scenario === 'stale' ? 4 * 60_000 : 60_000;
    return {
      sessionId: missionSessionId,
      harness: 'claude-code',
      repository: standalone ? null : 'orchard/sync',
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
        scope: this.scope(),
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

  private scope() {
    if (this.overInitiative()) {
      return { kind: 'initiative', id: '1', title: 'Public launch' };
    }
    return this.scenario === 'standalone'
      ? { kind: 'epic', id: 'DL-12', title: 'Standalone epic' }
      : { kind: 'epic', ...epic };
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
}
