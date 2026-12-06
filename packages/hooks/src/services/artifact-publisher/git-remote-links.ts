import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);

/** Reads where a working directory's repository came from, for an artifact's `links`. */
export class GitRemoteLinks {
  static readonly TIMEOUT_MS = 2_000;

  /** The `owner/name` of the `origin` remote and the checked-out branch, each left out when git can't say. */
  static async read(
    directory: string,
  ): Promise<{ repository: string | undefined; branch: string | undefined }> {
    const [remote, branch] = await Promise.all([
      GitRemoteLinks.git(directory, ['remote', 'get-url', 'origin']),
      GitRemoteLinks.git(directory, ['symbolic-ref', '--short', '-q', 'HEAD']),
    ]);

    return {
      repository: GitRemoteLinks.repository(remote),
      branch: branch?.slice(0, 256),
    };
  }

  private static async git(
    directory: string,
    args: string[],
  ): Promise<string | undefined> {
    try {
      const { stdout } = await run('git', args, {
        cwd: directory,
        timeout: GitRemoteLinks.TIMEOUT_MS,
      });

      return stdout.trim() === '' ? undefined : stdout.trim();
    } catch {
      return undefined;
    }
  }

  private static repository(remote: string | undefined): string | undefined {
    const match = /[/:]([^/:]+)\/([^/:]+?)(?:\.git)?\/?$/u.exec(remote ?? '');

    return match === null ? undefined : `${match[1]}/${match[2]}`.slice(0, 256);
  }
}
