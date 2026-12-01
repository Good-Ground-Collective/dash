import { describe, expect, it } from 'vitest';
import { HttpGithubProjectFollows } from '#lib/api/github-project-follows/github-project-follows.ts';
import { GithubProjectFollowFlow } from '#lib/connections/github-project-follow-flow.ts';

const connectionId = '0b7d6a1e-1111-4c1a-9a51-2f1f6a3c0001';
const roadmap = {
  id: 'PVT_roadmap',
  number: 7,
  title: 'Roadmap',
  owner: 'acme',
};

interface Sent {
  url: string;
  method: string | undefined;
  body: string;
}

/** A flow over a Mission Control that answers each call with the next of `answers`. */
class Harness {
  readonly sent: Sent[] = [];
  readonly flow: GithubProjectFollowFlow;
  private readonly answers: (() => Response)[];

  constructor(props: { answers: (() => Response)[] }) {
    this.answers = [...props.answers];
    this.flow = new GithubProjectFollowFlow({
      follows: new HttpGithubProjectFollows({
        baseUrl: 'https://api.example.test',
        fetch: async (input, init) => {
          this.sent.push({
            url: String(input),
            method: init?.method,
            body: String(init?.body ?? ''),
          });
          const answer = this.answers.shift();
          return answer === undefined
            ? new Response(null, { status: 500 })
            : answer();
        },
      }),
    });
  }

  static refusal(props: { status: number; code: string; message?: string }) {
    return () =>
      Response.json(
        { code: props.code, message: props.message },
        { status: props.status },
      );
  }
}

describe('GithubProjectFollowFlow', () => {
  it('lists what is followed on a connection', async () => {
    const harness = new Harness({
      answers: [() => Response.json({ follows: [roadmap] })],
    });

    const outcome = await harness.flow.load({ id: connectionId });

    expect(outcome).toEqual({ kind: 'follows', follows: [roadmap] });
    expect(harness.sent[0]?.url).toBe(
      `https://api.example.test/api/connections/${connectionId}/github-project-follows`,
    );
  });

  it('lists a page of Projects, and asks for older ones with the cursor', async () => {
    const harness = new Harness({
      answers: [
        () => Response.json({ projects: [roadmap], nextCursor: 'abc' }),
        () => Response.json({ projects: [], nextCursor: null }),
      ],
    });

    const first = await harness.flow.projects({ id: connectionId });
    const second = await harness.flow.projects({
      id: connectionId,
      after: 'abc',
    });

    expect(first).toEqual({
      kind: 'projects',
      page: { projects: [roadmap], nextCursor: 'abc' },
    });
    expect(second.kind).toBe('projects');
    expect(harness.sent[0]?.url).toMatch(/\/github-projects$/u);
    expect(harness.sent[1]?.url).toMatch(/\/github-projects\?after=abc$/u);
  });

  it('follows a Project with a POST of it and answers everything followed', async () => {
    const harness = new Harness({
      answers: [() => Response.json({ follows: [roadmap] }, { status: 201 })],
    });

    const outcome = await harness.flow.follow({
      id: connectionId,
      project: roadmap,
    });

    expect(outcome).toEqual({ kind: 'follows', follows: [roadmap] });
    expect(harness.sent[0]?.method).toBe('POST');
    expect(JSON.parse(harness.sent[0]?.body ?? '{}')).toEqual(roadmap);
  });

  it('unfollows a Project with a DELETE of its encoded node id', async () => {
    const harness = new Harness({
      answers: [() => Response.json({ follows: [] })],
    });

    const outcome = await harness.flow.unfollow({
      id: connectionId,
      projectId: 'PVT/odd id',
    });

    expect(outcome).toEqual({ kind: 'follows', follows: [] });
    expect(harness.sent[0]?.method).toBe('DELETE');
    expect(harness.sent[0]?.url).toMatch(
      /\/github-project-follows\/PVT%2Fodd%20id$/u,
    );
  });
});

describe('GithubProjectFollowFlow refusals', () => {
  it('reports a personal account without a Projects token as unreadable', async () => {
    const harness = new Harness({
      answers: [
        Harness.refusal({ status: 422, code: 'GITHUB_PROJECTS_UNREADABLE' }),
      ],
    });

    expect(await harness.flow.projects({ id: connectionId })).toEqual({
      kind: 'unreadable',
    });
  });

  it('shows the message of a rate limit or the follow limit', async () => {
    const harness = new Harness({
      answers: [
        Harness.refusal({
          status: 429,
          code: 'GITHUB_PROJECTS_RATE_LIMITED',
          message: 'Try again after 10:00 UTC.',
        }),
        Harness.refusal({
          status: 422,
          code: 'GITHUB_PROJECT_FOLLOW_LIMIT',
          message: 'A connection follows at most 50 Projects.',
        }),
      ],
    });

    expect(await harness.flow.projects({ id: connectionId })).toEqual({
      kind: 'problem',
      message: 'Try again after 10:00 UTC.',
    });
    expect(
      await harness.flow.follow({ id: connectionId, project: roadmap }),
    ).toEqual({
      kind: 'problem',
      message: 'A connection follows at most 50 Projects.',
    });
  });
});

describe('GithubProjectFollowFlow other failures', () => {
  it('keeps any other failure to its own words', async () => {
    const harness = new Harness({
      answers: [
        Harness.refusal({
          status: 500,
          code: 'BOOM',
          message: 'database password is hunter2',
        }),
      ],
    });

    const outcome = await harness.flow.load({ id: connectionId });

    expect(outcome).toEqual({
      kind: 'problem',
      message: 'Dash couldn’t list what you follow. Reload to try again.',
    });
  });

  it('reports a lost session as signed out', async () => {
    const harness = new Harness({
      answers: [Harness.refusal({ status: 401, code: 'SIGN_IN_REQUIRED' })],
    });

    expect(await harness.flow.load({ id: connectionId })).toEqual({
      kind: 'signed-out',
    });
  });
});
