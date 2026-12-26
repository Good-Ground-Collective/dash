import { z } from 'zod';
import type { Viewer } from '#lib/api/mission-control.ts';
import { SampleObjectives } from '#lib/objectives/__tests__/support/sample-objectives.ts';
import type { ObjectiveDetailPageEvent } from '#lib/server/objectives/objective-detail-loader.ts';
import { SampleTasks } from '#lib/tasks/__tests__/support/sample-tasks.ts';

/** The scope the stub's notes are filed under. */
export const noteScope = { repository: 'acme/app', kind: 'epic', id: '41' };

/** The time the stub says it read the notes. */
export const noteReadAt = '2026-12-05T10:00:00.000Z';

/** The signed-in person who visits. */
export const ada: Viewer = {
  id: 'u1',
  name: 'Ada Lovelace',
  email: 'ada@example.com',
  theme: 'characters',
  colorMode: null,
  timeZone: 'America/New_York',
};

/** A research thread linked to the objective, as Mission Control sends it. */
export const threadSummary = {
  id: '20000000-0000-4000-8000-000000000001',
  title: 'Which queue?',
  status: 'open',
  createdAt: '2026-12-05T10:00:00.000Z',
  updatedAt: '2026-12-05T10:00:00.000Z',
  answeredAt: null,
  latestTask: SampleTasks.task({
    state: 'done',
    resultArtifactId: 'artifact-1',
  }),
};

const reply = z.custom<() => Response>((value) => value instanceof Function);

const detailVisitPropsSchema = z.object({
  id: z.string(),
  viewer: z.custom<Viewer | null>(),
  answer: reply.optional(),
  mission: z
    .custom<(pathname: string) => Response>(
      (value) => value instanceof Function,
    )
    .optional(),
  activity: reply.optional(),
  attention: reply.optional(),
  profile: reply.optional(),
  notes: reply.optional(),
  research: reply.optional(),
  agents: reply.optional(),
  connect: reply.optional(),
  query: z.string().optional(),
  hasSessionCookie: z.boolean().default(true),
});

/**
 * One visit to an objective's page, with Mission Control's reads answered by the given responses
 * and each request recorded.
 */
export class DetailVisit {
  readonly queries: string[] = [];
  /** What the load said it depends on. */
  readonly depended: string[] = [];
  /** How often the signed-in person was asked for. */
  sessionReads = 0;
  private readonly props: z.infer<typeof detailVisitPropsSchema>;

  constructor(props: z.input<typeof detailVisitPropsSchema>) {
    this.props = detailVisitPropsSchema.parse(props);
  }

  get event(): ObjectiveDetailPageEvent {
    return {
      url: new URL(
        `http://localhost/objectives/${this.props.id}${this.props.query ?? ''}`,
      ),
      params: { id: this.props.id },
      locals: { hasSessionCookie: this.props.hasSessionCookie },
      depends: (...keys) => {
        this.depended.push(...keys);
      },
      fetch: async (input, init) => {
        const url = new URL(String(input));
        if (url.pathname === '/api/auth/get-session') return this.session();
        this.queries.push(
          `${init?.method ?? 'GET'} ${url.pathname}${url.search}`,
        );
        const startOrAttention = this.startOrAttentionRead(url.pathname);
        if (startOrAttention !== null) return startOrAttention;
        if (url.pathname.endsWith('/notes')) {
          return (
            this.props.notes ??
            (() =>
              Response.json({
                scope: noteScope,
                notes: [],
                readAt: noteReadAt,
              }))
          )();
        }
        if (url.pathname.endsWith('/tasks')) {
          return (
            this.props.research ?? (() => Response.json({ threads: [] }))
          )();
        }
        if (url.pathname.endsWith('/activity')) {
          return (
            this.props.activity ??
            (() => Response.json({ artifacts: [], waiting: [] }))
          )();
        }
        if (url.pathname.endsWith('/detail')) {
          return (
            this.props.profile ??
            (() => Response.json({ description: null, engineer: null }))
          )();
        }
        if (url.pathname.endsWith('/mission')) {
          return (
            this.props.mission ?? (() => Response.json({ mission: null }))
          )(url.pathname);
        }
        return (
          this.props.answer ??
          (() => Response.json(SampleObjectives.objectives()))
        )();
      },
    };
  }

  private session(): Response {
    this.sessionReads += 1;
    const { viewer } = this.props;
    return Response.json(viewer === null ? null : { user: viewer });
  }

  /** The answer to a Start mission sheet read or the attention read, `null` for any other path. */
  private startOrAttentionRead(pathname: string): Response | null {
    return this.startRead(pathname) ?? this.attentionRead(pathname);
  }

  /** What is stuck, nothing unless the visit says, `null` for any other path. */
  private attentionRead(pathname: string): Response | null {
    if (!pathname.endsWith('/attention')) return null;
    return (
      this.props.attention ??
      (() => Response.json({ items: [], incomplete: [] }))
    )();
  }

  /** The reads the Start mission sheet is filled from, `null` for any other path. */
  private startRead(pathname: string): Response | null {
    if (pathname === '/api/tasks/benches') {
      return Response.json({ benches: [] });
    }
    if (pathname === '/api/tasks/settings') {
      return Response.json({ defaultBenchId: null });
    }
    if (pathname === '/api/agent-profiles') {
      return (this.props.agents ?? (() => Response.json({ profiles: [] })))();
    }
    if (pathname === '/api/claude-tokens') {
      return Response.json({ tokens: [] });
    }
    if (pathname === '/integrations/github/connect') {
      return (
        this.props.connect ??
        (() => Response.json({ account: null, connections: [] }))
      )();
    }
    return null;
  }

  /** An objectives read with only the connection `capped` cut short. */
  static cappedRead(capped: string): () => Response {
    return () =>
      Response.json({
        ...SampleObjectives.objectives(),
        connections: ['c-acme', 'c-other'].map((id) =>
          SampleObjectives.connection({ id, truncated: id === capped }),
        ),
      });
  }
}
