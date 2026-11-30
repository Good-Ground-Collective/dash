import { mkdir, open, readdir, rm, stat } from 'node:fs/promises';

/** What sits at a lock path: nothing, a directory of leases, or the regular file an earlier version kept as its lock. */
export type LockListing =
  | { kind: 'missing' }
  | { kind: 'directory'; names: string[] }
  | { kind: 'legacy-file'; modifiedAt: number };

/**
 * The few file operations a lock is built from. Each answers a missing file or directory as a value,
 * so the lock decides what a vanished lock directory means.
 */
export class NodeLockFileSystem {
  /** What is at a lock path; a regular file there is an earlier version's lock, answered with its age. */
  async list(lockPath: string): Promise<LockListing> {
    try {
      return { kind: 'directory', names: await readdir(lockPath) };
    } catch (error) {
      if (NodeLockFileSystem.hasCode(error, 'ENOENT')) {
        return { kind: 'missing' };
      }
      if (!NodeLockFileSystem.hasCode(error, 'ENOTDIR')) {
        throw error;
      }
    }

    const modifiedAt = await this.modifiedAt(lockPath);
    return modifiedAt === undefined
      ? { kind: 'missing' }
      : { kind: 'legacy-file', modifiedAt };
  }

  /** When a file was last changed, or `undefined` when it doesn't exist. */
  async modifiedAt(file: string): Promise<number | undefined> {
    try {
      return (await stat(file)).mtimeMs;
    } catch (error) {
      if (NodeLockFileSystem.hasCode(error, 'ENOENT')) {
        return undefined;
      }
      throw error;
    }
  }

  /** Creates an empty file that must not exist yet; false when it does, or its directory doesn't. */
  async createExclusive(file: string): Promise<boolean> {
    try {
      const handle = await open(file, 'wx');
      await handle.close();
      return true;
    } catch (error) {
      if (
        NodeLockFileSystem.hasCode(error, 'EEXIST') ||
        NodeLockFileSystem.hasCode(error, 'ENOENT') ||
        NodeLockFileSystem.hasCode(error, 'ENOTDIR')
      ) {
        return false;
      }
      throw error;
    }
  }

  /** Creates the directory; a file already there is left for the lock to read on its next look. */
  async makeDirectory(directory: string): Promise<void> {
    try {
      await mkdir(directory, { recursive: true });
    } catch (error) {
      if (!NodeLockFileSystem.hasCode(error, 'EEXIST')) {
        throw error;
      }
    }
  }

  /** Removes one regular file, never a directory. */
  async remove(file: string): Promise<void> {
    try {
      await rm(file, { force: true });
    } catch (error) {
      if (!NodeLockFileSystem.hasCode(error, 'ERR_FS_EISDIR')) {
        throw error;
      }
    }
  }

  private static hasCode(cause: unknown, code: string): boolean {
    return cause instanceof Error && 'code' in cause && cause.code === code;
  }
}
