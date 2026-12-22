import { describe, expect, it } from 'vitest';

import { needsYouAskSchema } from '#lib/needs-you/needs-you-ask-contracts.ts';

const artifactId = 'd0000000-0000-4000-8000-000000000001';

const ask = {
  context: 'Two designs.',
  questions: [
    {
      question: 'Which design?',
      header: 'Design',
      options: [
        { label: 'A', variant: { artifactId, key: 'a' } },
        { label: 'B', variant: { artifactId, key: 'b' } },
      ],
    },
  ],
  blocking: true,
  questionId: 'c0000000-0000-4000-8000-000000000002',
  openedAt: '2026-12-05T12:03:00.000Z',
};

const artifact = {
  artifactId,
  versionId: 'e0000000-0000-4000-8000-000000000001',
  title: 'Login screen',
  kind: 'html',
  widths: ['compact', 'wide'],
  version: 2,
  versions: 2,
  openComments: 3,
  variants: [
    { key: 'a', label: 'Option A', thumbnails: {} },
    {
      key: 'b',
      label: 'Option B',
      description: 'Denser',
      thumbnails: { compact: 'https://artifacts.example.test/t.png' },
    },
  ],
};

describe('needsYouAskSchema artifacts', () => {
  it('keeps the artifacts an ask is about and the variant each option picks', () => {
    const parsed = needsYouAskSchema.parse({ ...ask, artifacts: [artifact] });

    expect(parsed.artifacts).toEqual([artifact]);
    expect(
      parsed.questions[0]?.options.map(({ variant }) => variant?.key),
    ).toEqual(['a', 'b']);
  });

  it('still parses an artifact from a Mission Control that sends no versionId', () => {
    const { versionId: _versionId, ...older } = artifact;

    const parsed = needsYouAskSchema.parse({ ...ask, artifacts: [older] });

    expect(parsed.artifacts?.[0]?.versionId).toBeUndefined();
    expect(parsed.artifacts?.[0]?.title).toBe('Login screen');
  });

  it('leaves artifacts out of an ask that has none', () => {
    expect(needsYouAskSchema.parse(ask).artifacts).toBeUndefined();
  });
});

describe('needsYouAskSchema actions', () => {
  it('keeps the actions an ask carries', () => {
    const actions = [{ label: 'Open', url: 'https://example.com/a' }];

    expect(needsYouAskSchema.parse({ ...ask, actions }).actions).toEqual(
      actions,
    );
  });

  it('leaves actions out of an ask that has none', () => {
    expect(needsYouAskSchema.parse(ask)).not.toHaveProperty('actions');
  });
});
