import { chmod, copyFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const hooksPackage = '@good-ground-collective/dash-hooks';

/** What a finished `npm install` of dash-hooks leaves behind, with `binary` standing in for its executable. */
export class DashHooksInstall {
  static async write(
    directory: string,
    version: string,
    binary: string,
  ): Promise<void> {
    const installedBin = path.join(directory, 'node_modules', '.bin');
    const packageDirectory = path.join(directory, 'node_modules', hooksPackage);
    await mkdir(installedBin, { recursive: true });
    await mkdir(packageDirectory, { recursive: true });
    await copyFile(binary, path.join(installedBin, 'dash-hooks'));
    await chmod(path.join(installedBin, 'dash-hooks'), 0o755);
    await writeFile(
      path.join(packageDirectory, 'package.json'),
      JSON.stringify({ name: hooksPackage, version }),
    );
  }
}
