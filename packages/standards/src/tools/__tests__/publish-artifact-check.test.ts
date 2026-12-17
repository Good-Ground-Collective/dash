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

  it('reports a width given twice', () => {
    expect(
      PublishArtifactCheck.problems(
        Publications.of({ widths: ['wide', 'wide'] }),
      ),
    ).toEqual([{ path: 'widths', message: 'Give each width once.' }]);
  });

  it('reports a variant key given twice', () => {
    const content = Publications.of({
      path: undefined,
      variants: [
        { key: 'a', label: 'A', path: '/work/a.html' },
        { key: 'a', label: 'B', path: '/work/b.html' },
      ],
    });

    expect(PublishArtifactCheck.problems(content)).toEqual([
      { path: 'variants', message: 'Give each variant key once.' },
    ]);
  });
});
