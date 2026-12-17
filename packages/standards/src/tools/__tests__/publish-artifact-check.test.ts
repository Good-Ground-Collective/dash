import { describe, expect, it } from 'vitest';

import {
  type PublicationCheckInput,
  PublishArtifactCheck,
} from '#src/tools/publish-artifact-check.js';

class Publications {
  static of(
    changes: Partial<PublicationCheckInput> = {},
  ): PublicationCheckInput {
    return { widths: ['compact'], path: '/work/page.html', ...changes };
  }
}

describe('PublishArtifactCheck', () => {
  it('reports nothing for one file', () => {
    expect(PublishArtifactCheck.problems(Publications.of())).toEqual([]);
  });

  it('reports nothing for labelled variants', () => {
    const content = Publications.of({
      path: undefined,
      variants: [
        { key: 'a', label: 'A', path: '/work/a.html' },
        { key: 'b', label: 'B', path: '/work/b.html' },
      ],
    });

    expect(PublishArtifactCheck.problems(content)).toEqual([]);
  });

  it('reports a call with neither a file nor variants', () => {
    expect(
      PublishArtifactCheck.problems(Publications.of({ path: undefined })),
    ).toEqual([{ path: 'path', message: 'Give either `path` or `variants`.' }]);
  });

  it('reports a call with both a file and variants', () => {
    const content = Publications.of({
      variants: [{ key: 'a', label: 'A', path: '/work/a.html' }],
    });

    expect(PublishArtifactCheck.problems(content)).toEqual([
      {
        path: 'variants',
        message: 'Give either `path` or `variants`, not both.',
      },
    ]);
  });
});

describe('PublishArtifactCheck repeats', () => {
  it.each([
    [['wide', 'wide'], ['widths.1']],
    [['compact', 'wide', 'compact'], ['widths.2']],
    [['wide', 'wide', 'wide'], ['widths.1']],
  ] as const)('reports widths %j at %j', (widths, paths) => {
    const problems = PublishArtifactCheck.problems(
      Publications.of({ widths: [...widths] }),
    );

    expect(problems).toEqual(
      paths.map((path) => ({ path, message: 'Give each width once.' })),
    );
  });

  it.each([
    [['a', 'a'], ['variants.1.key']],
    [['a', 'b', 'a', 'a'], ['variants.2.key']],
    [
      ['a', 'b', 'a', 'b'],
      ['variants.2.key', 'variants.3.key'],
    ],
  ] as const)('reports variant keys %j at %j', (keys, paths) => {
    const content = Publications.of({
      path: undefined,
      variants: keys.map((key) => ({
        key,
        label: key,
        path: `/work/${key}.html`,
      })),
    });

    expect(PublishArtifactCheck.problems(content)).toEqual(
      paths.map((path) => ({ path, message: 'Give each variant key once.' })),
    );
  });
});
