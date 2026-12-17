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

import { ArtifactSourceFolders } from '#src/services/tool-server/publish-artifact/artifact-source-folders.js';
import { OutsideArtifactFoldersError } from '#src/services/tool-server/tool-server-errors.js';

let root: string;
let home: string;
let temporary: string;

beforeEach(async () => {
  root = await realpath(await mkdtemp(path.join(tmpdir(), 'dash-folders-')));
  home = path.join(root, 'home');
  temporary = path.join(root, 'temporary');
  await mkdir(home);
  await mkdir(temporary);
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

class Folders {
  static async checkout(folder: string): Promise<string> {
    await mkdir(path.join(folder, '.git'), { recursive: true });
    return folder;
  }

  static async admitted(props: {
    cwd: string | undefined;
    file: string;
    temporaryFolders?: string[];
  }): Promise<boolean> {
    const allowance = new ArtifactSourceFolders({
      homeFolder: home,
      temporaryFolders: props.temporaryFolders ?? [temporary],
    }).forWorkingFolder(props.cwd);

    return allowance
      .pathToRead({ given: props.file, resolved: props.file })
      .then(
        () => true,
        (cause: unknown) => {
          if (cause instanceof OutsideArtifactFoldersError) {
            return false;
          }
          throw cause;
        },
      );
  }
}

describe('ArtifactSourceFolders for a project in a git checkout', () => {
  it('allows the working folder, the rest of the checkout and the temporary folders, and nothing else', async () => {
    const checkout = await Folders.checkout(path.join(home, 'app'));
    const cwd = path.join(checkout, 'packages', 'web');
    await mkdir(cwd, { recursive: true });
    const admitted = (file: string) => Folders.admitted({ cwd, file });

    expect(await admitted(path.join(cwd, 'a.html'))).toBe(true);
    expect(await admitted(path.join(checkout, 'docs', 'b.html'))).toBe(true);
    expect(await admitted(path.join(temporary, 'c.html'))).toBe(true);
    expect(await admitted(path.join(home, 'notes.html'))).toBe(false);
    expect(await admitted(path.join(home, 'app-secrets', 'd.html'))).toBe(
      false,
    );
    expect(await admitted(path.join(root, 'e.html'))).toBe(false);
  });

  it('treats a linked worktree as its own checkout, so the checkout it was made from stays outside', async () => {
    const main = await Folders.checkout(path.join(home, 'app'));
    const worktree = path.join(main, 'trees', 'feature');
    await mkdir(path.join(worktree, 'src'), { recursive: true });
    await writeFile(
      path.join(worktree, '.git'),
      `gitdir: ${path.join(main, '.git', 'worktrees', 'feature')}\n`,
    );
    const cwd = path.join(worktree, 'src');

    expect(
      await Folders.admitted({ cwd, file: path.join(worktree, 'a.html') }),
    ).toBe(true);
    expect(
      await Folders.admitted({ cwd, file: path.join(main, 'b.html') }),
    ).toBe(false);
  });

  it('allows only the working folder when it is in no checkout', async () => {
    const cwd = path.join(home, 'loose');
    await mkdir(cwd);

    expect(
      await Folders.admitted({ cwd, file: path.join(cwd, 'a.html') }),
    ).toBe(true);
    expect(
      await Folders.admitted({ cwd, file: path.join(home, 'b.html') }),
    ).toBe(false);
  });

  it('follows a working folder that is a symlink, and judges files by where they really are', async () => {
    const real = path.join(home, 'real');
    await mkdir(real);
    const linked = path.join(home, 'linked');
    await symlink(real, linked);

    expect(
      await Folders.admitted({ cwd: linked, file: path.join(real, 'a.html') }),
    ).toBe(true);
    expect(
      await Folders.admitted({
        cwd: linked,
        file: path.join(linked, 'a.html'),
      }),
    ).toBe(true);
  });
});

describe('ArtifactSourceFolders when the working folder is the home folder or above it', () => {
  it('lets in nothing from a working folder that is the home folder', async () => {
    expect(
      await Folders.admitted({ cwd: home, file: path.join(home, 'a.html') }),
    ).toBe(false);
    expect(
      await Folders.admitted({
        cwd: home,
        file: path.join(temporary, 'a.html'),
      }),
    ).toBe(true);
  });

  it('lets in nothing from a working folder that contains the home folder, including the root', async () => {
    for (const cwd of [root, '/']) {
      expect(
        await Folders.admitted({ cwd, file: path.join(home, 'a.html') }),
      ).toBe(false);
      expect(
        await Folders.admitted({ cwd, file: path.join(root, 'a.html') }),
      ).toBe(false);
    }
  });

  it('counts a home folder that is a symlink by where it leads', async () => {
    const aliasRoot = path.join(root, 'alias');
    await symlink(home, aliasRoot);
    const folders = new ArtifactSourceFolders({
      homeFolder: aliasRoot,
      temporaryFolders: [],
    }).forWorkingFolder(home);

    await expect(
      folders.pathToRead({
        given: 'a.html',
        resolved: path.join(home, 'a.html'),
      }),
    ).rejects.toBeInstanceOf(OutsideArtifactFoldersError);
  });

  it('counts the working folder but not the checkout when the checkout is the home folder', async () => {
    await Folders.checkout(home);
    const cwd = path.join(home, 'project');
    await mkdir(cwd);

    expect(
      await Folders.admitted({ cwd, file: path.join(cwd, 'a.html') }),
    ).toBe(true);
    expect(
      await Folders.admitted({ cwd, file: path.join(home, 'b.html') }),
    ).toBe(false);
  });
});

describe('ArtifactSourceFolders without a usable working folder', () => {
  it('allows only the temporary folders when the call has no working folder, a relative one or one that is not there', async () => {
    for (const cwd of [undefined, 'project', path.join(home, 'missing')]) {
      expect(
        await Folders.admitted({ cwd, file: path.join(home, 'a.html') }),
      ).toBe(false);
      expect(
        await Folders.admitted({ cwd, file: path.join(temporary, 'a.html') }),
      ).toBe(true);
    }
  });

  it('judges a temporary folder that is a symlink by where it leads, and ignores one that is not there', async () => {
    const alias = path.join(root, 'temporary-alias');
    await symlink(temporary, alias);
    const temporaryFolders = [alias, path.join(root, 'no-such-folder')];

    expect(
      await Folders.admitted({
        cwd: undefined,
        file: path.join(temporary, 'a.html'),
        temporaryFolders,
      }),
    ).toBe(true);
    expect(
      await Folders.admitted({
        cwd: undefined,
        file: path.join(root, 'no-such-folder', 'a.html'),
        temporaryFolders,
      }),
    ).toBe(false);
  });
});

describe('ArtifactSourceFolders when a temporary folder is the home folder or above it', () => {
  it('lets in nothing from it, the same as for a project folder, and names it in the refusal', async () => {
    const folders = new ArtifactSourceFolders({
      homeFolder: home,
      temporaryFolders: [root, temporary],
    });
    const allowance = folders.forWorkingFolder(undefined);

    await expect(
      allowance.pathToRead({
        given: 'a.html',
        resolved: path.join(root, 'a.html'),
      }),
    ).rejects.toMatchObject({
      allowedFolders: [temporary],
      homeOrAboveFolders: [root],
    });
    expect(
      await allowance.pathToRead({
        given: 'b.html',
        resolved: path.join(temporary, 'b.html'),
      }),
    ).toBe(path.join(temporary, 'b.html'));
  });

  it('lets in nothing when the temporary folder is the root', async () => {
    for (const file of [path.join(root, 'a.html'), '/etc/a.html']) {
      expect(
        await Folders.admitted({
          cwd: undefined,
          file,
          temporaryFolders: ['/'],
        }),
      ).toBe(false);
    }
  });
});

describe('ArtifactSourceFolders given folders that are not usable', () => {
  it('ignores a temporary folder that is empty or not an absolute path, and keeps the others', async () => {
    const temporaryFolders = ['', 'relative/tmp', temporary];

    expect(
      await Folders.admitted({
        cwd: undefined,
        file: path.join(temporary, 'a.html'),
        temporaryFolders,
      }),
    ).toBe(true);
    expect(
      await Folders.admitted({
        cwd: undefined,
        file: path.join(root, 'a.html'),
        temporaryFolders,
      }),
    ).toBe(false);
  });

  it('lets in no folder at all when the home folder is empty or not an absolute path, so the limit stays strict', async () => {
    const cwd = path.join(root, 'project');
    await mkdir(cwd);

    for (const homeFolder of ['', 'relative-home']) {
      const allowance = new ArtifactSourceFolders({
        homeFolder,
        temporaryFolders: [temporary],
      }).forWorkingFolder(cwd);

      for (const file of [
        path.join(cwd, 'a.html'),
        path.join(temporary, 'a.html'),
      ]) {
        await expect(
          allowance.pathToRead({ given: file, resolved: file }),
        ).rejects.toMatchObject({
          allowedFolders: [],
          homeOrAboveFolders: [],
          homeKnown: false,
        });
      }
    }
  });
});
