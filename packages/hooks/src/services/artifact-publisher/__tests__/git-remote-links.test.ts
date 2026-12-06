import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ArtifactScratch } from '#src/__tests__/support/artifact-scratch/artifact-scratch.js';
import { GitRemoteLinks } from '#src/services/artifact-publisher/git-remote-links.js';

let scratch: ArtifactScratch;

beforeEach(() => {
  scratch = new ArtifactScratch();
});

afterEach(async () => {
  await scratch.remove();
});

describe('GitRemoteLinks.read', () => {
  it.each([
    'git@github.com:Good-Ground-Collective/dash.git',
    'https://github.com/Good-Ground-Collective/dash.git',
    'https://github.com/Good-Ground-Collective/dash',
  ])('names the repository and branch from origin %s', async (remote) => {
    scratch.git(['init', '-q', '-b', 'feat/mockups']);
    scratch.git(['remote', 'add', 'origin', remote]);

    await expect(GitRemoteLinks.read(scratch.directory)).resolves.toEqual({
      repository: 'Good-Ground-Collective/dash',
      branch: 'feat/mockups',
    });
  });

  it('leaves out the repository when there is no origin', async () => {
    scratch.git(['init', '-q', '-b', 'main']);

    await expect(GitRemoteLinks.read(scratch.directory)).resolves.toEqual({
      repository: undefined,
      branch: 'main',
    });
  });

  it('returns nothing when the directory is not there', async () => {
    await expect(
      GitRemoteLinks.read(path.join(scratch.directory, 'missing')),
    ).resolves.toEqual({ repository: undefined, branch: undefined });
  });
});
