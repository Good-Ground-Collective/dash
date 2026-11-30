import { afterEach, describe, expect, it, vi } from 'vitest';
import { MissionControlNeedsYouLoader } from '#lib/server/needs-you/needs-you-loader.ts';

const item = {
  id: 'aaaaaaaa-0000-4000-8000-000000000001',
  reportedBy: '2f0f6d1e-0000-4c1a-9a51-2f1f6a3c0099',
  sessionId: 'session-1',
  agentId: 'hooks-builder',
  kind: 'needs_input',
  question: { text: 'Which outbox path?' },
  openedAt: '2026-11-27T12:00:00.000Z',
  where: {
    harness: 'claude-code',
    machine: 'studio-mini',
    benchId: 'studio-mini',
    reporterName: 'studio-mini',
  },
  resolvedAt: null,
};

class Answers {
  readonly paths: string[] = [];
  private readonly items: () => Response;

  constructor(props: { items?: () => Response }) {
    this.items = props.items ?? (() => Response.json({ items: [item] }));
  }

  readonly fetch: typeof fetch = async (input) => {
    this.paths.push(new URL(String(input)).pathname);
    return this.items();
  };
}

const loader = new MissionControlNeedsYouLoader({
  apiBaseUrl: 'https://api.example.test',
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('MissionControlNeedsYouLoader', () => {
  it('reads the open items, each with where its agent runs, and nothing else', async () => {
    const answers = new Answers({});

    const waiting = await loader.read({ fetch: answers.fetch });

    expect(waiting[0]).toMatchObject({
      question: { text: 'Which outbox path?' },
      where: { harness: 'claude-code' },
    });
    expect(answers.paths).toEqual(['/api/needs-you']);
  });

  it.each([
    ['can’t be listed', () => new Response('down', { status: 503 }), 1],
    ['are malformed', () => Response.json({ items: [{ id: 'nope' }] }), 1],
    [
      'are refused as signed out',
      () => Response.json({ code: 'SIGN_IN_REQUIRED' }, { status: 401 }),
      0,
    ],
  ])('shows nothing when the items %s', async (_reason, items, warnings) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const answers = new Answers({ items });

    const waiting = await loader.read({ fetch: answers.fetch });

    expect(waiting).toEqual([]);
    expect(warn).toHaveBeenCalledTimes(warnings);
  });
});
