import { z } from 'zod';
import { ada } from '#support/github/github-feed-connections.ts';

const projectSchema = z.object({
  id: z.string().min(1),
  number: z.number().int().positive(),
  title: z.string(),
  owner: z.string().min(1),
});

type Project = z.infer<typeof projectSchema>;

interface FollowsAnswer {
  status: number;
  body: object;
}

const pathPattern =
  /^\/api\/connections\/(?<id>[\w-]+)\/(?<route>github-projects|github-project-follows)(?:\/(?<projectId>[\w-]+))?$/u;
const pageSize = 10;

/** Invented Projects, none from a real account, most recently updated first. */
const catalog: readonly Project[] = Array.from({ length: 12 }, (_, index) => ({
  id: `PVT_synthetic_${String(index + 1)}`,
  number: index + 1,
  title: `Synthetic Project ${String(index + 1)}`,
  owner: 'acme-synthetic',
}));

/**
 * Mission Control's `/api/connections/:id/github-projects` and `/github-project-follows` for the
 * e2e tests, in memory for any connection id. The personal connection `ada`, which has no Projects
 * token, answers 422 `GITHUB_PROJECTS_UNREADABLE` to both, as Mission Control does. The listing is the invented `catalog` of twelve
 * Projects in pages of ten, the cursor being the offset of the next page.
 */
export class GithubProjectFollowsStub {
  private follows = new Map<string, Project[]>();

  reset(): void {
    this.follows = new Map();
  }

  /** The answer to a request for one of the stub's paths. */
  serve(props: {
    method: string;
    pathname: string;
    query: URLSearchParams;
    body: string;
    signedIn: boolean;
  }): FollowsAnswer {
    if (!props.signedIn) {
      return { status: 401, body: { code: 'SIGN_IN_REQUIRED' } };
    }
    const groups = pathPattern.exec(props.pathname)?.groups ?? {};
    const id = groups['id'] ?? '';
    if (id === ada) {
      return { status: 422, body: { code: 'GITHUB_PROJECTS_UNREADABLE' } };
    }
    if (groups['route'] === 'github-projects') {
      return this.page(props.query.get('after'));
    }
    if (props.method === 'POST') {
      return this.follow({ id, body: props.body });
    }
    if (props.method === 'DELETE') {
      this.follows.set(
        id,
        this.held(id).filter(({ id: held }) => held !== groups['projectId']),
      );
    }
    return { status: 200, body: { follows: this.held(id) } };
  }

  private follow(props: { id: string; body: string }): FollowsAnswer {
    const parsed = projectSchema.safeParse(JSON.parse(props.body || '{}'));
    if (!parsed.success) {
      return { status: 400, body: { code: 'VALIDATION' } };
    }
    this.follows.set(props.id, [
      ...this.held(props.id).filter(({ id }) => id !== parsed.data.id),
      parsed.data,
    ]);
    return { status: 201, body: { follows: this.held(props.id) } };
  }

  private page(after: string | null): FollowsAnswer {
    const start = after === null ? 0 : Number(after);
    const end = start + pageSize;
    return {
      status: 200,
      body: {
        projects: catalog.slice(start, end),
        nextCursor: end < catalog.length ? String(end) : null,
      },
    };
  }

  private held(id: string): Project[] {
    return this.follows.get(id) ?? [];
  }

  /** Whether the stub answers `pathname`. */
  static handles(pathname: string): boolean {
    return pathPattern.test(pathname);
  }
}
