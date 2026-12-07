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
      number: 1,
      status: 'open',
      addressedInVersion: null,
      createdAt: new Date('2026-12-04T12:00:00.000Z'),
      ...overrides,
    };
  }
}

const { comment } = Samples;

describe('StudioThreads', () => {
  it('lists a general note as sent to the agent, with what to expect next', () => {
    const [thread] = StudioThreads.of({
      comments: [comment({})],
      artifactId: 'd0000000-0000-4000-8000-000000000001',
      agent: 'juniper',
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
      agent: 'juniper',
    });

    expect(thread).toMatchObject({
      where: 'Variant A',
      snippet: 'Tool',
      pinned: true,
    });
  });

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
      agent: 'juniper',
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
      agent: 'juniper',
    });

    expect(addressed).toMatchObject({
      state: 'addressed',
      status: 'juniper made v4',
      detail: null,
    });
    expect(resolved).toMatchObject({ state: 'resolved', status: 'Resolved' });
  });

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
      agent: 'juniper',
    });

    expect(threads.map(({ number }) => number)).toEqual([1, 2]);
  });
});
