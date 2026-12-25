import { z } from 'zod';
import { missionStartRequestSchema } from '#lib/api/objective-missions/objective-mission-contracts.ts';

/** The thread the stub's started and already running missions chat in, one `TasksStub` seeds. */
export const missionThreadId = '10000000-0000-4000-8000-000000000001';

const readinessSchema = z.enum(['ready', 'warning', 'failing']);
const startSchema = z.enum(['ok', 'running', 'refused']);
const chatSchema = z.enum(['none', 'running', 'done']);

interface Reply {
  status: number;
  body: object;
}

/**
 * Mission Control's `GET /objectives/:id/mission/readiness` and
 * `POST /objectives/:id/mission/start`, and the `missionChat` beside the mission read. Hooks:
 * `POST /objectives/__stub/readiness?name=ready|warning|failing` picks the checks,
 * `__stub/mission-start?name=ok|running|refused` how a start is answered,
 * `__stub/mission-chat?state=none|running|done` the chat on every objective, and
 * `GET /objectives/__stub/mission-starts` what was asked and started.
 */
export class ObjectivesMissionStartStub {
  private readiness: z.infer<typeof readinessSchema> = 'ready';
  private start: z.infer<typeof startSchema> = 'ok';
  private chat: z.infer<typeof chatSchema> = 'none';
  private asked: Record<string, string>[] = [];
  private started: object[] = [];

  reset(): void {
    this.readiness = 'ready';
    this.start = 'ok';
    this.chat = 'none';
    this.asked = [];
    this.started = [];
  }

  /** The stub's answer to a readiness, start or hook request, `null` for any other. */
  answer(props: {
    url: URL;
    method: string;
    body: string;
    signedIn: boolean;
  }): Reply | null {
    const { url } = props;
    if (url.pathname.startsWith('/objectives/__stub/')) return this.hook(url);
    if (!props.signedIn) return null;
    if (/^\/objectives\/[^/]+\/mission\/readiness$/u.test(url.pathname)) {
      this.asked.push(Object.fromEntries(url.searchParams));
      return { status: 200, body: this.report() };
    }
    if (
      props.method === 'POST' &&
      /^\/objectives\/[^/]+\/mission\/start$/u.test(url.pathname)
    ) {
      return this.begin(props.body);
    }
    return null;
  }

  /** A mission read with the person's chat beside it. */
  withChat(url: URL, reply: Reply): Reply {
    if (!/^\/objectives\/[^/]+\/mission$/u.test(url.pathname)) return reply;
    const missionChat =
      this.chat === 'none'
        ? null
        : {
            threadId: missionThreadId,
            state: this.chat === 'done' ? 'done' : 'running',
          };
    return { status: reply.status, body: { ...reply.body, missionChat } };
  }

  private hook(url: URL): Reply | null {
    const name = url.searchParams.get('name');
    if (url.pathname === '/objectives/__stub/readiness') {
      this.readiness = readinessSchema.parse(name);
    } else if (url.pathname === '/objectives/__stub/mission-start') {
      this.start = startSchema.parse(name);
    } else if (url.pathname === '/objectives/__stub/mission-chat') {
      this.chat = chatSchema.parse(url.searchParams.get('state'));
    } else if (url.pathname !== '/objectives/__stub/mission-starts') {
      return null;
    }
    return {
      status: 200,
      body: { asked: this.asked, started: this.started },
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

  private report() {
    const failing = this.readiness === 'failing';
    const resetsAt = new Date(Date.now() + 2 * 60 * 60_000).toISOString();
    return {
      ready: !failing,
      checks: [
        { id: 'breakdown', status: 'pass', detail: null },
        failing
          ? {
              id: 'github',
              status: 'fail',
              detail: 'The agent has no GitHub identity.',
            }
          : { id: 'github', status: 'pass', detail: null },
        { id: 'bench', status: 'pass', detail: null },
        {
          id: 'claude',
          status: this.readiness === 'warning' ? 'warn' : 'pass',
          detail: `“Eighty” has ${this.readiness === 'warning' ? '18' : '60'}% of its five-hour window left; resets ${resetsAt}.`,
        },
      ],
    };
  }
}
