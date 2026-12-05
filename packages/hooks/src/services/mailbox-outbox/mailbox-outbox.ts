import { readdir } from 'node:fs/promises';
import path from 'node:path';

/**
 * Finds the envelope files waiting in session mailboxes: every `<root>/<session>/outbox/<name>.json`
 * that is not a dot-file. Writers build a file under a dot-name and rename it into place, so a file
 * found here is complete. Paths come back sorted by session, then by file name.
 */
export class MailboxOutbox {
  static async waiting(root: string): Promise<string[]> {
    const sessions = await readdir(root, { withFileTypes: true }).catch(
      () => [],
    );
    const files: string[] = [];

    for (const session of sessions
      .filter((entry) => entry.isDirectory())
      .map(({ name }) => name)
      .sort()) {
      const outbox = path.join(root, session, 'outbox');
      const names = await readdir(outbox).catch(() => []);
      files.push(
        ...names
          .filter((name) => !name.startsWith('.') && name.endsWith('.json'))
          .sort()
          .map((name) => path.join(outbox, name)),
      );
    }

    return files;
  }

  static async hasWaiting(root: string): Promise<boolean> {
    return (await MailboxOutbox.waiting(root)).length > 0;
  }
}
