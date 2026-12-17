import { vi } from 'vitest';

import { NodeLockFileSystem } from '#src/services/file-lock/lock-file-system.js';

/** Makes the release of a lock fail, as a full disk would, while taking a lock still works. */
export class LockReleaseFailure {
  /** Lasts until `vi.restoreAllMocks`. */
  static install(): void {
    const original = NodeLockFileSystem.prototype.createExclusive;

    vi.spyOn(
      NodeLockFileSystem.prototype,
      'createExclusive',
    ).mockImplementation(function createExclusive(
      this: NodeLockFileSystem,
      file: string,
    ) {
      return file.endsWith('.released')
        ? Promise.reject(new Error('disk full'))
        : original.call(this, file);
    });
  }
}
