import { describe, expect, it } from 'vitest';
import type { ArtifactComment } from '#lib/api/artifact-comments/artifact-comment-contracts.ts';
import { ArtifactTextPins } from '#lib/artifacts/passages/artifact-text-pins.ts';

const artifactId = 'd0000000-0000-4000-8000-000000000001';
const textAnchor = {
  quote: 'grouped layout',
  prefix: 'moves to the ',
  suffix: ' next week.',
  sourceLines: { start: 3, end: 3 },
};

class Samples {
  static comment(overrides: Partial<ArtifactComment>): ArtifactComment {
    return {
      id: 'f0000000-0000-4000-8000-000000000001',
      artifactId,
      version: 2,
      variantKey: 'reading',
      authorName: 'Ada',
      body: 'Say when.',
      anchor: null,
      textAnchor,
      number: 1,
      status: 'open',
      addressedInVersion: null,
      createdAt: new Date('2026-12-04T12:00:00.000Z'),
      ...overrides,
    };
  }
}

const { comment } = Samples;

describe('ArtifactTextPins', () => {
  it('sends each open passage comment of the variant with its number and text anchor, from any version', () => {
    const pins = ArtifactTextPins.of({
      comments: [
        comment({ number: 2, version: 3 }),
        comment({ number: 1, version: 1 }),
      ],
      artifactId,
      variantKey: 'reading',
    });

    expect(pins).toEqual([
      { number: 1, textAnchor },
      { number: 2, textAnchor },
    ]);
  });

  it('leaves out element pins, general notes, resolved comments and other variants and artifacts', () => {
    const pins = ArtifactTextPins.of({
      comments: [
        comment({ number: 1, textAnchor: null }),
        comment({ number: 2, status: 'resolved' }),
        comment({ number: 3, variantKey: 'other' }),
        comment({
          number: 4,
          artifactId: 'd0000000-0000-4000-8000-0000000000ff',
        }),
        comment({ number: 5, status: 'addressed', addressedInVersion: 3 }),
      ],
      artifactId,
      variantKey: 'reading',
    });

    expect(pins.map(({ number }) => number)).toEqual([5]);
  });

  it('sends no more than 100 passages', () => {
    const comments = Array.from({ length: 120 }, (_, index) =>
      comment({ number: index + 1 }),
    );

    const pins = ArtifactTextPins.of({
      comments,
      artifactId,
      variantKey: 'reading',
    });

    expect(pins).toHaveLength(100);
  });
});
