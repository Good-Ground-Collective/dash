import type { IncomingMessage, ServerResponse } from 'node:http';
import { z } from 'zod';

import { StubRequest } from '#support/stub-request.ts';

const workSchema = z.object({
  key: z.string().min(1),
  summary: z.string().min(1),
  kind: z.enum(['idea', 'epic']),
});

type Work = z.infer<typeof workSchema>;

interface FollowsAnswer {
  status: number;
  body: object;
}

const followsPathPattern =
  /^\/api\/jira\/sites\/(?<id>[\w-]+)\/(?<route>follows|follow-search)(?:\/(?<key>[\w-]+))?$/u;
const searchesPath = '/__stub/jira-follow-searches';
const maxMatches = 50;

/** Invented ideas and epics, none from a real site. */
const catalog: readonly Work[] = [
  { key: 'NOVA-1', summary: 'Faster onboarding for new teams', kind: 'idea' },
  { key: 'NOVA-2', summary: 'Shared dashboards for planning', kind: 'idea' },
  { key: 'NOVA-3', summary: 'Offline mode for field crews', kind: 'idea' },
  { key: 'ACME-7', summary: 'Guided setup wizard', kind: 'epic' },
  { key: 'ACME-2', summary: 'Sample data for new workspaces', kind: 'epic' },
  { key: 'ACME-3', summary: 'Onboarding checklist rework', kind: 'epic' },
  { key: 'ACME-4', summary: 'Export planning reports to PDF', kind: 'epic' },
];

/**
 * Mission Control's `/api/jira/sites/:id/follows` and `/follow-search` for the e2e tests, in
 * memory for any site id. A search matches the invented `catalog` by key or by words of the
 * summary, answers at most 50, and a search for `refused` answers as Atlassian rejecting the
 * token, and one for `many` as a site with 120 matches, to show the cap. `GET
 * /__stub/jira-follow-searches` lists the texts searched, so a test can prove how many requests
 * typing sent.
 */
export class JiraFollowsStub {
  private follows = new Map<string, Work[]>();
  private searches: string[] = [];

  reset(): void {
    this.follows = new Map();
    this.searches = [];
  }

  /** Answers the request when `url` is one of the stub's, and says whether it did. */
  async serve(props: {
    request: IncomingMessage;
    response: ServerResponse;
    url: URL;
    signedIn: boolean;
  }): Promise<boolean> {
    if (!JiraFollowsStub.handles(props.url.pathname)) {
      return false;
    }
    StubRequest.respond({
      response: props.response,
      answer: this.reply({
        method: props.request.method ?? 'GET',
        url: props.url,
        body: await StubRequest.body(props.request),
        signedIn: props.signedIn,
      }),
    });
    return true;
  }

  private reply(props: {
    method: string;
    url: URL;
    body: string;
    signedIn: boolean;
  }): FollowsAnswer {
    if (props.url.pathname === searchesPath) {
      return { status: 200, body: { searches: this.searches } };
    }
    if (!props.signedIn) {
      return { status: 401, body: { code: 'SIGN_IN_REQUIRED' } };
    }
    const groups = followsPathPattern.exec(props.url.pathname)?.groups ?? {};
    const id = groups['id'] ?? '';
    if (groups['route'] === 'follow-search') {
      return this.search(props.url.searchParams.get('q') ?? '');
    }
    if (props.method === 'POST') {
      return this.follow({ id, body: props.body });
    }
    if (props.method === 'DELETE') {
      this.follows.set(
        id,
        this.held(id).filter(({ key }) => key !== groups['key']),
      );
    }
    return { status: 200, body: { follows: this.held(id) } };
  }

  private follow(props: { id: string; body: string }): FollowsAnswer {
    const parsed = workSchema.safeParse(JSON.parse(props.body || '{}'));
    if (!parsed.success) {
      return { status: 400, body: { code: 'VALIDATION' } };
    }
    this.follows.set(props.id, [
      ...this.held(props.id).filter(({ key }) => key !== parsed.data.key),
      parsed.data,
    ]);
    return { status: 201, body: { follows: this.held(props.id) } };
  }

  private search(text: string): FollowsAnswer {
    this.searches.push(text);
    const wanted = text.trim().toLowerCase();
    if (wanted.length < 2) {
      return { status: 400, body: { code: 'VALIDATION' } };
    }
    if (wanted === 'refused') {
      return {
        status: 422,
        body: {
          code: 'JIRA_SITE_REFUSED',
          message:
            'Atlassian rejected the token for example-synthetic.atlassian.net. Remove the site and add it again with a new token.',
        },
      };
    }
    const matches =
      wanted === 'many'
        ? JiraFollowsStub.generated(120)
        : catalog.filter(
            ({ key, summary }) =>
              key.toLowerCase() === wanted ||
              wanted
                .split(/\s+/u)
                .every((word) => summary.toLowerCase().includes(word)),
          );
    return { status: 200, body: { matches: matches.slice(0, maxMatches) } };
  }

  private held(id: string): Work[] {
    return this.follows.get(id) ?? [];
  }

  /** Whether the stub answers `pathname`. */
  static handles(pathname: string): boolean {
    return followsPathPattern.test(pathname) || pathname === searchesPath;
  }

  private static generated(count: number): Work[] {
    return Array.from({ length: count }, (_, index) => ({
      key: `NOVA-${String(100 + index)}`,
      summary: `Planning epic number ${String(index + 1)}`,
      kind: 'epic' as const,
    }));
  }
}
