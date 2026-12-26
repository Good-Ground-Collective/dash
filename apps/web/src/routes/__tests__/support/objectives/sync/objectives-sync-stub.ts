import { z } from 'zod';
import { acmeConnectionId } from '#support/objectives/objectives-items.ts';

const answerSchema = z.enum(['accepted', 'cooldown', 'gone']);
const finishedSchema = z.object({
  status: z.enum(['synced', 'skipped', 'stale', 'failed']),
  message: z.string().nullable().default(null),
});

const answers = {
  accepted: {
    status: 202,
    body: {
      connectionId: acmeConnectionId,
      startedAt: '2026-12-25T10:00:00.000Z',
    },
  },
  cooldown: {
    status: 429,
    body: { code: 'OBJECTIVE_SYNC_COOLDOWN', retryAfterSeconds: 42 },
  },
  gone: { status: 404, body: { code: 'OBJECTIVE_NOT_FOUND' } },
} satisfies Record<z.infer<typeof answerSchema>, StubReply>;

interface StubReply {
  status: number;
  body: Record<string, string | number>;
}

interface Read {
  lastSyncedAt?: string | null;
}

/**
 * Mission Control's `POST /objectives/:id/sync` and the finish event of the read it starts.
 * `POST /objectives/__stub/sync-answer?name=` picks `accepted`, a 42 second `cooldown` or `gone`;
 * `sync-finished?status=&message=` publishes `objectives.sync.finished` for the GitHub
 * connection; `sync-read?minutesAgo=` moves when that connection last synced, `never` for a
 * first read that hasn't finished; `sync-requests` lists the syncs asked for.
 */
export class ObjectivesSyncStub {
  private answer: z.infer<typeof answerSchema> = 'accepted';
  private requests: string[] = [];
  private read: Read = {};

  reset(): void {
    this.answer = 'accepted';
    this.requests = [];
    this.read = {};
  }

  /** What the stub's connection list says instead of the scenario's own values. */
  overrides(): Read {
    return this.read;
  }

  start(pathname: string): StubReply {
    this.requests.push(pathname);
    return answers[this.answer];
  }

  hook(props: {
    url: URL;
    publish: (frame: { type: string; data: object }) => void;
  }): { status: number; body: object } | null {
    const { pathname, searchParams } = props.url;
    if (pathname === '/objectives/__stub/sync-answer') {
      this.answer = answerSchema.parse(searchParams.get('name'));
    } else if (pathname === '/objectives/__stub/sync-read') {
      this.read = {
        lastSyncedAt: ObjectivesSyncStub.ago(searchParams.get('minutesAgo')),
      };
    } else if (pathname === '/objectives/__stub/sync-finished') {
      const finished = finishedSchema.parse(Object.fromEntries(searchParams));
      props.publish({
        type: 'objectives.sync.finished',
        data: {
          connectionId: searchParams.get('connectionId') ?? acmeConnectionId,
          finishedAt: new Date().toISOString(),
          ...finished,
        },
      });
    } else if (pathname !== '/objectives/__stub/sync-requests') {
      return null;
    }
    return { status: 200, body: { requests: this.requests } };
  }

  static handles(pathname: string): boolean {
    return /^\/objectives\/[^/]+\/sync$/u.test(pathname);
  }

  private static ago(minutes: string | null): string | null {
    if (minutes === 'never') return null;
    return new Date(Date.now() - Number(minutes) * 60_000).toISOString();
  }
}
