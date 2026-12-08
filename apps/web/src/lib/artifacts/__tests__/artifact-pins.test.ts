import { describe, expect, it } from 'vitest';
import type { ArtifactComment } from '#lib/api/artifact-comments/artifact-comment-contracts.ts';
import { ArtifactPins } from '#lib/artifacts/artifact-pins.ts';

const artifactId = 'd0000000-0000-4000-8000-000000000001';
const anchor = {
  selector: '#total',
  textSnippet: 'Total',
  box: { x: 1, y: 2, width: 3, height: 4 },
  viewportWidth: 420,
};

class Samples {
  static comment(overrides: Partial<ArtifactComment>): ArtifactComment {
    return {
      id: 'f0000000-0000-4000-8000-000000000001',
      artifactId,
      version: 2,
      variantKey: 'A',
      authorName: 'Ada',
      body: 'Round it.',
      anchor,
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

describe('ArtifactPins', () => {
  it('sends each pinned comment of the variant with its number and anchor, from any version', () => {
    const pins = ArtifactPins.of({
      comments: [
        comment({ number: 2, version: 3 }),
        comment({ number: 1, version: 1 }),
      ],
      artifactId,
      variantKey: 'A',
    });

    expect(pins).toEqual([
      { number: 1, anchor },
      { number: 2, anchor },
    ]);
  });

  it('leaves out general notes, other variants, other artifacts and resolved comments', () => {
    const pins = ArtifactPins.of({
      comments: [
        comment({ number: 1, anchor: null }),
        comment({ number: 2, variantKey: 'B' }),
        comment({
          number: 3,
          artifactId: 'd0000000-0000-4000-8000-0000000000ff',
        }),
        comment({ number: 4, status: 'resolved' }),
        comment({ number: 5, status: 'addressed', addressedInVersion: 3 }),
      ],
      artifactId,
      variantKey: 'A',
    });

    expect(pins.map(({ number }) => number)).toEqual([5]);
  });

  it('sends no more pins than the frame draws', () => {
    const comments = Array.from({ length: 120 }, (_, index) =>
      comment({ number: index + 1 }),
    );

    expect(
      ArtifactPins.of({ comments, artifactId, variantKey: 'A' }),
    ).toHaveLength(100);
  });
});
