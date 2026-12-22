import type { Viewer } from '#lib/api/mission-control.ts';
import { SampleObjectives } from '#lib/objectives/__tests__/support/sample-objectives.ts';
import type { ObjectiveDetailPageEvent } from '#lib/server/objectives/objective-detail-loader.ts';

/** The scope the stub's notes are filed under. */
export const noteScope = { repository: 'acme/app', kind: 'epic', id: '41' };

/** The time the stub says it read the notes. */
export const noteReadAt = '2026-12-05T10:00:00.000Z';

/**
 * One visit to an objective's page, with Mission Control's reads answered by the given responses
 * and each request recorded.
 */
export class DetailVisit {
  readonly queries: string[] = [];

  constructor(
    private readonly props: {
      id: string;
      viewer: Viewer | null;
      answer?: () => Response;
      mission?: () => Response;
      activity?: () => Response;
      profile?: () => Response;
      notes?: () => Response;
      research?: () => Response;
      query?: string;
    },
  ) {}

  get event(): ObjectiveDetailPageEvent {
    return {
      url: new URL(
        `http://localhost/objectives/${this.props.id}${this.props.query ?? ''}`,
      ),
      params: { id: this.props.id },
      parent: async () => ({ viewer: this.props.viewer, recoveryCodes: null }),
      fetch: async (input, init) => {
        const url = new URL(String(input));
        this.queries.push(
          `${init?.method ?? 'GET'} ${url.pathname}${url.search}`,
        );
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
        if (url.pathname === '/api/tasks/benches') {
          return Response.json({ benches: [] });
        }
        if (url.pathname === '/api/tasks/settings') {
          return Response.json({ defaultBenchId: null });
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
          )();
        }
        return (
          this.props.answer ??
          (() => Response.json(SampleObjectives.objectives()))
        )();
      },
    };
  }
}
