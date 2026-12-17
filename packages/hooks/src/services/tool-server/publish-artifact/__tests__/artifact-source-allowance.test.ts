import {
  mkdir,
  mkdtemp,
  realpath,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { OutsideFoldersRefusal } from '#src/__tests__/support/outside-folders-refusal/outside-folders-refusal.js';
import { ArtifactSourceAllowance } from '#src/services/tool-server/publish-artifact/artifact-source-allowance.js';
import { OutsideArtifactFoldersError } from '#src/services/tool-server/tool-server-errors.js';

let root: string;
let project: string;
let allowance: ArtifactSourceAllowance;

beforeEach(async () => {
  root = await realpath(await mkdtemp(path.join(tmpdir(), 'dash-allowance-')));
  project = path.join(root, 'project');
  await mkdir(project);
  await mkdir(path.join(root, 'project-secrets'));
  await mkdir(path.join(root, 'outside'));
  await writeFile(path.join(project, 'page.html'), 'page');
  await writeFile(path.join(root, 'project-secrets', 'key.html'), 'secret');
  await writeFile(path.join(root, 'outside', 'key.html'), 'secret');
  await symlink(
    path.join(root, 'outside', 'key.html'),
    path.join(project, 'file-link'),
  );
  await symlink(path.join(root, 'outside'), path.join(project, 'folder-link'));
  await symlink(
    path.join(root, 'nowhere'),
    path.join(project, 'dangling-link'),
  );
  await symlink(
    path.join(project, 'page.html'),
    path.join(project, 'inside-link'),
  );
  allowance = new ArtifactSourceAllowance({
    allowedFolders: [project],
    homeOrAboveFolders: [],
  });
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

class Admitting {
  static pathToRead(file: string) {
    return allowance.pathToRead({ given: file, resolved: file });
  }
}

describe('ArtifactSourceAllowance admitting a file', () => {
  it('returns the real path of a file in an allowed folder, and of a link that leads to another file there', async () => {
    const page = path.join(project, 'page.html');

    expect(await Admitting.pathToRead(page)).toBe(page);
    expect(await Admitting.pathToRead(path.join(project, 'inside-link'))).toBe(
      page,
    );
  });

  it('returns a file that is not there, as the content check will report it, when it would be in an allowed folder', async () => {
    const missing = path.join(project, 'sub', 'missing.html');

    expect(await Admitting.pathToRead(missing)).toBe(missing);
  });

  it('removes `..` segments before judging where a file is', async () => {
    const page = path.join(project, 'page.html');

    expect(await Admitting.pathToRead(`${project}/sub/../page.html`)).toBe(
      page,
    );
    await expect(
      Admitting.pathToRead(`${project}/../outside/key.html`),
    ).rejects.toBeInstanceOf(OutsideArtifactFoldersError);
    expect(
      await Admitting.pathToRead(`${project}/../project/missing.html`),
    ).toBe(path.join(project, 'missing.html'));
  });
});

describe('ArtifactSourceAllowance refusing a file', () => {
  it('refuses a file in a sibling folder whose name starts with the allowed folder name', async () => {
    await expect(
      Admitting.pathToRead(path.join(root, 'project-secrets', 'key.html')),
    ).rejects.toBeInstanceOf(OutsideArtifactFoldersError);
  });

  it('refuses a link to a file outside, a file reached through a link to a folder outside, and a link that leads nowhere', async () => {
    for (const leaving of [
      path.join(project, 'file-link'),
      path.join(project, 'folder-link', 'key.html'),
      path.join(project, 'folder-link', 'missing.html'),
      path.join(project, 'dangling-link'),
      path.join(project, 'dangling-link', 'inner.html'),
    ]) {
      await expect(Admitting.pathToRead(leaving)).rejects.toBeInstanceOf(
        OutsideArtifactFoldersError,
      );
    }
  });

  it('names the file as the agent gave it, with the allowed folders and the ones left out for being the home folder or above it', async () => {
    const withHome = new ArtifactSourceAllowance({
      allowedFolders: [project],
      homeOrAboveFolders: [root],
    });
    const refused = withHome.pathToRead({
      given: '../outside/key.html',
      resolved: path.join(root, 'outside', 'key.html'),
    });

    await expect(refused).rejects.toMatchObject({
      file: '../outside/key.html',
      allowedFolders: [project],
      homeOrAboveFolders: [root],
      homeKnown: true,
    });
    await expect(refused).rejects.toThrowError(
      OutsideFoldersRefusal.message({
        given: '../outside/key.html',
        allowed: project,
        notCounted: root,
      }),
    );
  });

  it('says when no folder counts because the home folder is not known', async () => {
    const unknownHome = new ArtifactSourceAllowance({
      allowedFolders: [],
      homeOrAboveFolders: [],
      homeKnown: false,
    });

    await expect(
      unknownHome.pathToRead({ given: 'a.html', resolved: '/x/a.html' }),
    ).rejects.toThrowError(
      OutsideFoldersRefusal.message({
        given: 'a.html',
        allowed: 'none',
        homeUnknown: true,
      }),
    );
  });
});
