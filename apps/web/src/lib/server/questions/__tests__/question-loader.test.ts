import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Viewer } from '#lib/api/mission-control.ts';
import { SampleNeedsYouItems } from '#lib/needs-you/__tests__/support/sample-needs-you-items.ts';
import {
  MissionControlQuestionLoader,
  type QuestionPageEvent,
} from '#lib/server/questions/question-loader.ts';

const ada: Viewer = {
  id: 'u1',
  name: 'Ada Lovelace',
  email: 'ada@example.com',
  theme: 'characters',
  colorMode: null,
  timeZone: 'America/New_York',
};

const questionId = 'c0000000-0000-4000-8000-000000000001';
const artifactId = 'd0000000-0000-4000-8000-000000000001';

const item = SampleNeedsYouItems.questionWithArtifacts({
  id: 'aaaaaaaa-0000-4000-8000-000000000001',
  openedAt: '2026-12-04T11:56:00.000Z',
});

const note = {
  id: 'f0000000-0000-4000-8000-000000000001',
  artifactId,
  version: 3,
  variantKey: null,
  authorName: 'Ada Lovelace',
  body: 'Show the tool only while it is running.',
  anchor: null,
  textAnchor: null,
  number: 1,
  status: 'open',
  addressedInVersion: null,
  createdAt: '2026-12-04T12:00:00.000Z',
  updatedAt: '2026-12-04T12:00:00.000Z',
};

const loader = new MissionControlQuestionLoader({
  apiBaseUrl: 'https://api.example.test',
});

class QuestionVisit {
  readonly paths: string[] = [];

  constructor(
    private readonly props: {
      id?: string;
      viewer: Viewer | null;
      items?: () => Response;
      comments?: () => Response;
    },
  ) {}

  get event(): QuestionPageEvent {
    const id = this.props.id ?? questionId;
    return {
      url: new URL(`http://localhost/questions/${id}`),
      params: { id },
      parent: async () => ({ viewer: this.props.viewer, recoveryCodes: null }),
      fetch: async (input) => {
        const { pathname } = new URL(String(input));
        this.paths.push(pathname);
        if (pathname === '/api/needs-you') {
          return (
            this.props.items ?? (() => Response.json({ items: [item] }))
          )();
        }
        return (
          this.props.comments ?? (() => Response.json({ comments: [note] }))
        )();
      },
    };
  }
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('MissionControlQuestionLoader', () => {
  it('finds the open question and the comments on its artifact', async () => {
    const visit = new QuestionVisit({ viewer: ada });

    const { state } = await loader.load(visit.event);

    expect(state.status).toBe('loaded');
    if (state.status !== 'loaded') return;
    expect(state.question.ask.questionId).toBe(questionId);
    expect(state.question.item.id).toBe(item.id);
    expect(state.comments).toHaveLength(1);
    expect(state.comments?.[0]).toMatchObject({
      body: 'Show the tool only while it is running.',
      anchor: null,
    });
    expect(visit.paths).toEqual([
      '/api/needs-you',
      `/api/artifacts/${artifactId}/comments`,
    ]);
  });

  it('answers 404 for a question that is not open to the viewer', async () => {
    await expect(
      loader.load(
        new QuestionVisit({
          viewer: ada,
          id: 'c0000000-0000-4000-8000-0000000000ff',
        }).event,
      ),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('answers 404 when nothing is waiting on the viewer', async () => {
    await expect(
      loader.load(
        new QuestionVisit({
          viewer: ada,
          items: () => Response.json({ items: [] }),
        }).event,
      ),
    ).rejects.toMatchObject({ status: 404 });
  });
});

describe('MissionControlQuestionLoader when Mission Control fails', () => {
  it('reads a failed read of what is waiting as failed, without failing the page', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const { state } = await loader.load(
      new QuestionVisit({
        viewer: ada,
        items: () => new Response('down', { status: 503 }),
      }).event,
    );

    expect(state).toEqual({ status: 'failed' });
  });

  it('keeps the question when the comments cannot be read', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const { state } = await loader.load(
      new QuestionVisit({
        viewer: ada,
        comments: () => new Response('down', { status: 503 }),
      }).event,
    );

    expect(state.status).toBe('loaded');
    expect(state.status === 'loaded' ? state.comments : undefined).toBeNull();
  });
});

describe('MissionControlQuestionLoader signed out', () => {
  it('sends a signed-out visitor to sign in and back, reading nothing', async () => {
    const visit = new QuestionVisit({ viewer: null });

    await expect(loader.load(visit.event)).rejects.toMatchObject({
      status: 303,
      location: `/sign-in?returnTo=${encodeURIComponent(`/questions/${questionId}`)}`,
    });
    expect(visit.paths).toEqual([]);
  });
});
