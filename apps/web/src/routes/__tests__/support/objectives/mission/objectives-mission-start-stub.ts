import { z } from 'zod';
import { missionStartRequestSchema } from '#lib/api/objective-missions/objective-mission-contracts.ts';
import { MissionPreparationStub } from './preparation/mission-preparation-stub.ts';

/** The thread the stub's started and already running missions chat in, one `TasksStub` seeds. */
export const missionThreadId = '10000000-0000-4000-8000-000000000001';

const markedForHost = 'acme/app#7';
const readinessSchema = z.enum([
  'ready',
  'warning',
  'failing',
  'host',
  'host-blocked',
  'bench-warning',
  'bench-failing',
  'no-tickets',
  'unsynced-dependencies',
  'empty-epic',
  'full-bench-no-tickets',
  'newer-checks',
]);
export type ReadinessScenario = z.infer<typeof readinessSchema>;
const startSchema = z.enum([
  'ok',
  'running',
  'refused',
  'needs-mac',
  'refused-repository',
]);
export type StartScenario = z.infer<typeof startSchema>;

interface Reply {
  status: number;
  body: object;
}

/**
 * Mission Control's `GET /objectives/:id/mission/readiness` and
 * `POST /objectives/:id/mission/start`, with `MissionPreparationStub` for preparation chats.
 * Hooks:
 * `POST /objectives/__stub/readiness?name=ready|warning|failing|host|host-blocked|bench-warning|bench-failing|no-tickets|unsynced-dependencies|empty-epic|full-bench-no-tickets|newer-checks`
 * picks the checks, `&marked=` naming the work a `host` answer finds marked for a Mac host. These
 * change the ticket row: `no-tickets` fails it, `unsynced-dependencies` warns, `empty-epic` warns
 * and `full-bench-no-tickets` fails it and the bench. Of those four, preparing helps all but
 * `unsynced-dependencies`. `newer-checks` adds a Jira warning and two checks the sheet doesn't
 * know. The GitHub check warns while no repository is known or picked.
 * `__stub/mission-start?name=ok|running|refused|needs-mac|refused-repository` says how a start is
 * answered, and
 * `GET /objectives/__stub/mission-starts` what was asked and started. A start of work marked for a
 * host that doesn't confirm it is refused whatever `name` says.
 */
export class ObjectivesMissionStartStub {
  private readiness: ReadinessScenario = 'ready';
  private marked = markedForHost;
  private start: StartScenario = 'ok';
  private asked: Record<string, string>[] = [];
  private started: object[] = [];
  private readonly preparation = new MissionPreparationStub();

  reset(): void {
    this.readiness = 'ready';
    this.marked = markedForHost;
    this.start = 'ok';
    this.asked = [];
    this.started = [];
    this.preparation.reset();
  }

  /** The stub's answer to a readiness, start or hook request, `null` for any other. */
  answer(props: {
    url: URL;
    method: string;
    body: string;
    signedIn: boolean;
  }): Reply | null {
    const { url } = props;
    if (url.pathname.startsWith('/objectives/__stub/')) {
      return this.preparation.hook(url) ?? this.hook(url);
    }
    if (!props.signedIn) return null;
    const prepared = this.preparation.answer({
      ...props,
      threadId: missionThreadId,
    });
    if (prepared !== null) return prepared;
    if (/^\/objectives\/[^/]+\/mission\/readiness$/u.test(url.pathname)) {
      this.asked.push(Object.fromEntries(url.searchParams));
      return { status: 200, body: this.report(url.searchParams) };
    }
    if (
      props.method === 'POST' &&
      /^\/objectives\/[^/]+\/mission\/start$/u.test(url.pathname)
    ) {
      return this.begin(props.body);
    }
    return null;
  }

  private hook(url: URL): Reply | null {
    const name = url.searchParams.get('name');
    if (url.pathname === '/objectives/__stub/readiness') {
      this.readiness = readinessSchema.parse(name);
      this.marked = url.searchParams.get('marked') ?? markedForHost;
    } else if (url.pathname === '/objectives/__stub/mission-start') {
      this.start = startSchema.parse(name);
    } else if (url.pathname !== '/objectives/__stub/mission-starts') {
      return null;
    }
    return {
      status: 200,
      body: {
        asked: this.asked,
        started: this.started,
        prepared: this.preparation.prepared,
      },
    };
  }

  private begin(body: string): Reply {
    const request = missionStartRequestSchema.safeParse(JSON.parse(body));
    if (!request.success) {
      return { status: 400, body: { code: 'FST_ERR_VALIDATION' } };
    }
    if (this.start === 'refused') {
      return { status: 409, body: { code: 'MISSION_TOO_LARGE' } };
    }
    if (this.start === 'refused-repository') {
      return { status: 409, body: { code: 'MISSION_REPOSITORY_NOT_COVERED' } };
    }
    if (this.start === 'needs-mac') {
      return { status: 409, body: { code: 'TASK_HOST_NEEDS_MAC' } };
    }
    if (this.readiness === 'host' && request.data.hostConfirmed !== true) {
      return { status: 409, body: { code: 'TASK_HOST_NOT_CONFIRMED' } };
    }
    const mission = { threadId: missionThreadId, taskId: missionThreadId };
    if (this.start === 'running') {
      return {
        status: 409,
        body: { code: 'MISSION_ALREADY_RUNNING', ...mission },
      };
    }
    this.started.push(request.data);
    return { status: 201, body: mission };
  }

  private hostCheck() {
    const detail = `Marked for a Mac host: ${this.marked}.`;
    if (this.readiness === 'host') {
      return { id: 'host', status: 'warn', detail };
    }
    if (this.readiness === 'host-blocked') {
      return {
        id: 'host',
        status: 'fail',
        detail: `${detail} The bench is not a Mac.`,
      };
    }
    return { id: 'host', status: 'pass', detail: null };
  }

  private benchCheck() {
    if (this.readiness === 'bench-warning') {
      const detail = 'The bench has room for fewer tickets than asked.';
      return { id: 'bench', status: 'warn', detail };
    }
    if (
      this.readiness === 'bench-failing' ||
      this.readiness === 'full-bench-no-tickets'
    ) {
      const detail = 'The bench is full.';
      return { id: 'bench', status: 'fail', detail };
    }
    return { id: 'bench', status: 'pass', detail: null };
  }

  private breakdownCheck() {
    if (
      this.readiness === 'no-tickets' ||
      this.readiness === 'full-bench-no-tickets'
    ) {
      const detail = 'There are no tickets to work.';
      return { id: 'breakdown', status: 'fail', detail };
    }
    if (this.readiness === 'unsynced-dependencies') {
      const detail = 'Some dependencies are not synced.';
      return { id: 'breakdown', status: 'warn', detail };
    }
    if (this.readiness === 'empty-epic') {
      const detail = 'An open epic has no tickets.';
      return { id: 'breakdown', status: 'warn', detail };
    }
    return { id: 'breakdown', status: 'pass', detail: null };
  }

  private githubCheck(query: URLSearchParams) {
    if (this.readiness === 'failing') {
      const detail = 'The agent has no GitHub identity.';
      return { id: 'github', status: 'fail', detail };
    }
    if (this.preparation.objectiveHasNoRepository && !query.has('repository')) {
      const detail = 'No repository is picked yet.';
      return { id: 'github', status: 'warn', detail };
    }
    return { id: 'github', status: 'pass', detail: null };
  }

  private newerChecks() {
    if (this.readiness !== 'newer-checks') return [];
    return [
      {
        id: 'jira',
        status: 'warn',
        detail: 'The agent can’t move tickets in this project.',
      },
      { id: 'quota', status: 'warn', detail: 'The quota is nearly spent.' },
      { id: 'branch-rules', status: 'pass', detail: null },
    ];
  }

  private report(query: URLSearchParams) {
    const failing = this.readiness === 'failing';
    const blocked =
      failing ||
      this.readiness === 'no-tickets' ||
      this.readiness === 'full-bench-no-tickets' ||
      this.readiness === 'host-blocked' ||
      this.readiness === 'bench-failing';
    const resetsAt = new Date(Date.now() + 2 * 60 * 60_000).toISOString();
    return {
      ready: !blocked,
      preparation: this.preparation.report({
        helps: ['no-tickets', 'empty-epic', 'full-bench-no-tickets'].includes(
          this.readiness,
        ),
      }),
      checks: [
        this.breakdownCheck(),
        this.githubCheck(query),
        this.benchCheck(),
        this.hostCheck(),
        {
          id: 'claude',
          status: this.readiness === 'warning' ? 'warn' : 'pass',
          detail: `“Eighty” has ${this.readiness === 'warning' ? '18' : '60'}% of its five-hour window left; resets ${resetsAt}.`,
        },
        ...this.newerChecks(),
      ],
    };
  }
}
