import { mkdir, open, readdir, rm, stat } from 'node:fs/promises';

/**
 * The few file operations a lock is built from. Each answers a missing file or directory as a value,
 * so the lock decides what a vanished lock directory means.
 */
export interface LockFileSystem {
  /** The names in a directory, or `undefined` when it doesn't exist. */
  list(directory: string): Promise<string[] | undefined>;
  /** When a file was last changed, or `undefined` when it doesn't exist. */
  modifiedAt(file: string): Promise<number | undefined>;
  /** Creates an empty file that must not exist yet; false when it does, or its directory doesn't. */
  createExclusive(file: string): Promise<boolean>;
  makeDirectory(directory: string): Promise<void>;
  remove(file: string): Promise<void>;
}

export class NodeLockFileSystem implements LockFileSystem {
  async list(directory: string): Promise<string[] | undefined> {
    try {
      return await readdir(directory);
    } catch (error) {
      if (NodeLockFileSystem.hasCode(error, 'ENOENT')) {
        return undefined;
      }
      throw error;
    }
  }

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

  async createExclusive(file: string): Promise<boolean> {
    try {
      const handle = await open(file, 'wx');
      await handle.close();
      return true;
    } catch (error) {
      if (
        NodeLockFileSystem.hasCode(error, 'EEXIST') ||
        NodeLockFileSystem.hasCode(error, 'ENOENT')
      ) {
        return false;
      }
      throw error;
    }
  }

  async makeDirectory(directory: string): Promise<void> {
    await mkdir(directory, { recursive: true });
  }

  async remove(file: string): Promise<void> {
    await rm(file, { force: true });
  }

  private static hasCode(cause: unknown, code: string): boolean {
    return cause instanceof Error && 'code' in cause && cause.code === code;
  }
}
