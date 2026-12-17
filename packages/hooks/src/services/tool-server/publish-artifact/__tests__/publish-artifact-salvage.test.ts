import { describe, expect, it } from 'vitest';

import { PublishArtifactSalvage } from '#src/services/tool-server/publish-artifact/publish-artifact-salvage.js';

const withoutSource = {
  title: 'Layout',
  kind: 'html',
  widths: ['compact'],
};

const call = { ...withoutSource, path: '/a/b.html' };

describe('PublishArtifactSalvage', () => {
  it('reads every field of a valid call', () => {
    expect(PublishArtifactSalvage.from(call)).toEqual({
      readable: call,
      sourceReadable: true,
    });
  });

  it('drops a field with a problem in it and keeps the others', () => {
    expect(
      PublishArtifactSalvage.from({ ...call, title: '', widths: ['huge'] }),
    ).toEqual({
      readable: { kind: 'html', path: '/a/b.html' },
      sourceReadable: true,
    });
  });

  it('drops the whole of variants when one entry is wrong, and says the source cannot be relied on', () => {
    expect(
      PublishArtifactSalvage.from({
        ...withoutSource,
        variants: [
          { key: 'A', label: 'One', path: '/a/one.html' },
          { key: 'B', label: '', path: '/a/two.html' },
        ],
      }),
    ).toEqual({
      readable: withoutSource,
      sourceReadable: false,
    });
  });

  it('reads nothing from arguments that are not an object', () => {
    expect(PublishArtifactSalvage.from('Publish this')).toEqual({
      readable: {},
      sourceReadable: true,
    });
  });
});
