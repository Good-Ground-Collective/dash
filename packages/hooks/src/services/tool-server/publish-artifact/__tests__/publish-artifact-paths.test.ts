import { describe, expect, it } from 'vitest';

import { PublishArtifactPaths } from '#src/services/tool-server/publish-artifact/publish-artifact-paths.js';
import { RelativeArtifactPathError } from '#src/services/tool-server/tool-server-errors.js';

describe('PublishArtifactPaths', () => {
  it('keeps an absolute path as it is, whatever the working directory', () => {
    expect(
      PublishArtifactPaths.resolve({ path: '/a/b.html', cwd: '/work' }),
    ).toBe('/a/b.html');
    expect(
      PublishArtifactPaths.resolve({ path: '/a/b.html', cwd: undefined }),
    ).toBe('/a/b.html');
  });

  it('resolves a relative path against the working directory the call carries', () => {
    expect(
      PublishArtifactPaths.resolve({ path: '../out/b.html', cwd: '/work/app' }),
    ).toBe('/work/out/b.html');
  });

  it.each([
    ['no working directory', undefined],
    ['a working directory that is itself relative', 'work'],
  ])('refuses a relative path when there is %s', (_name, cwd) => {
    expect(() => PublishArtifactPaths.resolve({ path: 'b.html', cwd })).toThrow(
      new RelativeArtifactPathError({ path: 'b.html' }),
    );
  });
});
