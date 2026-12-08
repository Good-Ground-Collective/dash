import { describe, expect, it } from 'vitest';
import type { ArtifactComment } from '#lib/api/artifact-comments/artifact-comment-contracts.ts';
import { StudioThreads } from '#lib/artifacts/studio/studio-threads.ts';

class Samples {
  static comment(overrides: Partial<ArtifactComment>): ArtifactComment {
    return {
      id: 'f0000000-0000-4000-8000-000000000001',
      artifactId: 'd0000000-0000-4000-8000-000000000001',
      version: 3,
      variantKey: null,
      authorName: 'Ada',
      body: 'Tighten the rows.',
      anchor: null,
      textAnchor: null,
      number: 1,
      status: 'open',
      addressedInVersion: null,
      createdAt: new Date('2026-12-04T12:00:00.000Z'),
      ...overrides,
    };
  }
}

const { comment } = Samples;
const two = [
  { key: 'A', label: 'Dense table' },
  { key: 'B', label: 'Grouped' },
];
const one = [{ key: 'A', label: 'Dense table' }];

describe('StudioThreads', () => {
  it('lists a general note as sent to the agent, with what to expect next', () => {
    const [thread] = StudioThreads.of({
      comments: [comment({})],
      artifactId: 'd0000000-0000-4000-8000-000000000001',
      variants: two,
      agent: 'juniper',
      shownVersion: 3,
      detached: new Set<number>(),
    });

    expect(thread).toMatchObject({
      text: 'Tighten the rows.',
      on: 'v3',
      where: 'Whole artifact',
      snippet: null,
      pinned: false,
      state: 'waiting',
      status: 'Sent to juniper',
    });
    expect(thread?.detail).toContain('juniper reads it on its next step');
  });

  it('names the variant and the element a pinned comment is on', () => {
    const [thread] = StudioThreads.of({
      comments: [
        comment({
          variantKey: 'A',
          anchor: {
            selector: 'th.tool',
            textSnippet: 'Tool',
            box: { x: 0, y: 0, width: 10, height: 10 },
            viewportWidth: 420,
          },
        }),
      ],
      artifactId: 'd0000000-0000-4000-8000-000000000001',
      variants: two,
      agent: 'juniper',
      shownVersion: 3,
      detached: new Set<number>(),
    });

    expect(thread).toMatchObject({
      where: 'Variant A',
      snippet: 'Tool',
      pinned: true,
    });
  });
});

describe('StudioThreads filtering', () => {
  it('leaves out the comments on the question’s other artifacts', () => {
    const threads = StudioThreads.of({
      comments: [
        comment({}),
        comment({
          id: 'f0000000-0000-4000-8000-000000000002',
          artifactId: 'd0000000-0000-4000-8000-000000000002',
          number: 2,
        }),
      ],
      artifactId: 'd0000000-0000-4000-8000-000000000001',
      variants: two,
      agent: 'juniper',
      shownVersion: 3,
      detached: new Set<number>(),
    });

    expect(threads.map(({ id }) => id)).toEqual([
      'f0000000-0000-4000-8000-000000000001',
    ]);
  });
});

describe('StudioThreads progress', () => {
  it('says which version answered a comment, and when it is resolved', () => {
    const [addressed, resolved] = StudioThreads.of({
      comments: [
        comment({ status: 'addressed', addressedInVersion: 4 }),
        comment({
          id: 'f0000000-0000-4000-8000-000000000002',
          number: 2,
          status: 'resolved',
          createdAt: new Date('2026-12-04T12:05:00.000Z'),
        }),
      ],
      artifactId: 'd0000000-0000-4000-8000-000000000001',
      variants: two,
      agent: 'juniper',
      shownVersion: 3,
      detached: new Set<number>(),
    });

    expect(addressed).toMatchObject({
      state: 'addressed',
      status: 'juniper made v4',
      detail: null,
    });
    expect(resolved).toMatchObject({ state: 'resolved', status: 'Resolved' });
  });
});

describe('StudioThreads order', () => {
  it('lists the oldest comment first', () => {
    const threads = StudioThreads.of({
      comments: [
        comment({
          id: 'f0000000-0000-4000-8000-000000000002',
          number: 2,
          createdAt: new Date('2026-12-04T12:05:00.000Z'),
        }),
        comment({}),
      ],
      artifactId: 'd0000000-0000-4000-8000-000000000001',
      variants: two,
      agent: 'juniper',
      shownVersion: 3,
      detached: new Set<number>(),
    });

    expect(threads.map(({ number }) => number)).toEqual([1, 2]);
  });
});

describe('StudioThreads detached comments', () => {
  it('says a pinned comment is not attached in the shown version when the frame reports it detached', () => {
    const [thread] = StudioThreads.of({
      comments: [
        comment({
          version: 2,
          variantKey: 'A',
          anchor: {
            selector: '#legacy',
            textSnippet: 'Legacy',
            box: { x: 0, y: 0, width: 10, height: 10 },
            viewportWidth: 420,
          },
        }),
      ],
      artifactId: 'd0000000-0000-4000-8000-000000000001',
      variants: two,
      agent: 'juniper',
      shownVersion: 4,
      detached: new Set([1]),
    });

    expect(thread).toMatchObject({
      state: 'detached',
      status: 'Not attached in v4',
      detail:
        'Made on v2. Nothing in v4 matches that element, so it has no pin.',
    });
  });

  it('keeps See vN for a detached comment a version addressed, and never calls a general note detached', () => {
    const anchor = {
      selector: '#legacy',
      textSnippet: 'Legacy',
      box: { x: 0, y: 0, width: 10, height: 10 },
      viewportWidth: 420,
    };
    const [pinned, note] = StudioThreads.of({
      comments: [
        comment({ status: 'addressed', addressedInVersion: 3, anchor }),
        comment({
          id: 'f0000000-0000-4000-8000-000000000002',
          number: 2,
          createdAt: new Date('2026-12-04T13:00:00.000Z'),
        }),
      ],
      artifactId: 'd0000000-0000-4000-8000-000000000001',
      variants: two,
      agent: 'juniper',
      shownVersion: 4,
      detached: new Set([1, 2]),
    });

    expect(pinned).toMatchObject({ state: 'detached', seeVersion: 3 });
    expect(note).toMatchObject({ state: 'waiting', seeVersion: null });
  });
});

describe('StudioThreads comments on a passage', () => {
  const textAnchor = {
    quote: 'grouped layout',
    prefix: 'moves to the ',
    suffix: ' next week.',
    sourceLines: { start: 3, end: 3 },
  };

  it('lists the quoted passage as what the comment is about, pinned and marked as a passage', () => {
    const [thread] = StudioThreads.of({
      comments: [comment({ variantKey: 'A', textAnchor })],
      artifactId: 'd0000000-0000-4000-8000-000000000001',
      variants: two,
      agent: 'juniper',
      shownVersion: 3,
      detached: new Set<number>(),
    });

    expect(thread).toMatchObject({
      snippet: 'grouped layout',
      pinned: true,
      passage: true,
      state: 'waiting',
    });
  });

  it('says a passage the frame could not find is not attached in the shown version, in words about a passage', () => {
    const [thread] = StudioThreads.of({
      comments: [comment({ version: 2, variantKey: 'A', textAnchor })],
      artifactId: 'd0000000-0000-4000-8000-000000000001',
      variants: two,
      agent: 'juniper',
      shownVersion: 4,
      detached: new Set([1]),
    });

    expect(thread).toMatchObject({
      state: 'detached',
      status: 'Not attached in v4',
      detail:
        'Made on v2. That passage is not in v4 as it was written, so it is not marked.',
    });
  });

  it('leaves an element comment unmarked as a passage', () => {
    const [thread] = StudioThreads.of({
      comments: [comment({})],
      artifactId: 'd0000000-0000-4000-8000-000000000001',
      variants: two,
      agent: 'juniper',
      shownVersion: 3,
      detached: new Set<number>(),
    });

    expect(thread).toMatchObject({ passage: false, pinned: false });
  });
});

describe('StudioThreads See vN', () => {
  it('offers See vN for a comment a version addressed, and not once it is resolved', () => {
    const [addressed, resolved] = StudioThreads.of({
      comments: [
        comment({ status: 'addressed', addressedInVersion: 3 }),
        comment({
          id: 'f0000000-0000-4000-8000-000000000002',
          number: 2,
          status: 'resolved',
          addressedInVersion: 3,
          createdAt: new Date('2026-12-04T13:00:00.000Z'),
        }),
      ],
      artifactId: 'd0000000-0000-4000-8000-000000000001',
      variants: two,
      agent: 'juniper',
      shownVersion: 3,
      detached: new Set<number>(),
    });

    expect(addressed?.seeVersion).toBe(3);
    expect(resolved?.seeVersion).toBeNull();
  });
});

describe('StudioThreads single variant', () => {
  it('labels a thread by the only variant, without its letter', () => {
    const [thread] = StudioThreads.of({
      comments: [comment({ variantKey: 'A' })],
      artifactId: 'd0000000-0000-4000-8000-000000000001',
      variants: one,
      agent: 'juniper',
      shownVersion: 3,
      detached: new Set<number>(),
    });

    expect(thread?.where).toBe('Dense table');
  });

  it('keeps the letter for a stored comment on a variant that is gone', () => {
    const [thread] = StudioThreads.of({
      comments: [comment({ variantKey: 'B' })],
      artifactId: 'd0000000-0000-4000-8000-000000000001',
      variants: one,
      agent: 'juniper',
      shownVersion: 3,
      detached: new Set<number>(),
    });

    expect(thread?.where).toBe('Variant B');
  });
});
