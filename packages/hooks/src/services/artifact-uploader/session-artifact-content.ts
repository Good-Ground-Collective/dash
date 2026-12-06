import { readdir, readFile, stat, unlink } from 'node:fs/promises';
import path from 'node:path';

const contentName = /^[0-9a-f]{64}$/;
const hashInText = /(?<![0-9a-f])[0-9a-f]{64}(?![0-9a-f])/g;

/**
 * The content files in sessions' `artifacts/` folders: which are waiting to be uploaded and which
 * nothing needs any more. A writer puts the content there before the envelope that names it, so a
 * fresh file with no envelope yet is a publish in progress, never garbage.
 */
export class SessionArtifactContent {
  /** How long content nobody has confirmed or referenced counts as a publish in progress. */
  static readonly GRACE_MS = 10 * 60 * 1000;

  /** Whether any session holds content that is not confirmed and was written within the grace period. */
  static async anyWaiting(props: {
    root: string;
    isConfirmed: (sha256: string) => boolean;
  }): Promise<boolean> {
    const sessions = await readdir(props.root, { withFileTypes: true }).catch(
      () => [],
    );

    for (const session of sessions.filter((entry) => entry.isDirectory())) {
      const directory = path.join(props.root, session.name, 'artifacts');
      for (const name of await SessionArtifactContent.names(directory)) {
        if (
          !props.isConfirmed(name) &&
          (await SessionArtifactContent.ageMs(path.join(directory, name))) <
            SessionArtifactContent.GRACE_MS
        ) {
          return true;
        }
      }
    }
    return false;
  }

  /**
   * Deletes a session's content files that no envelope still waiting in its outbox names, provided
   * Mission Control is known to hold them, the caller says to discard them, or they have sat unclaimed
   * past the grace period. Keeps everything when an outbox file can't be read. Returns the files deleted.
   */
  static async sweep(props: {
    sessionDirectory: string;
    isConfirmed: (sha256: string) => boolean;
    discard?: ReadonlySet<string>;
  }): Promise<string[]> {
    const directory = path.join(props.sessionDirectory, 'artifacts');
    const names = await SessionArtifactContent.names(directory);
    if (names.length === 0) {
      return [];
    }
    const referenced = await SessionArtifactContent.referenced(
      path.join(props.sessionDirectory, 'outbox'),
    );
    if (referenced === undefined) {
      return [];
    }

    const removed: string[] = [];
    for (const name of names.filter(
      (candidate) => !referenced.has(candidate),
    )) {
      const file = path.join(directory, name);
      const dead =
        props.discard?.has(name) === true ||
        props.isConfirmed(name) ||
        (await SessionArtifactContent.ageMs(file)) >=
          SessionArtifactContent.GRACE_MS;
      if (dead && (await SessionArtifactContent.remove(file))) {
        removed.push(file);
      }
    }
    return removed;
  }

  /** The content files in the folder: a dot-file or any name but a hash is not content. */
  private static async names(directory: string): Promise<string[]> {
    const names = await readdir(directory).catch(() => []);
    return names.filter((name) => contentName.test(name));
  }

  /**
   * Every hash any waiting envelope file mentions. It reads the text, not the schema, so an envelope
   * this relay does not fully understand still keeps its content. `undefined` when a file can't be read.
   */
  private static async referenced(
    outbox: string,
  ): Promise<Set<string> | undefined> {
    const hashes = new Set<string>();
    const names = await readdir(outbox).catch(() => []);

    for (const name of names.filter(
      (candidate) => !candidate.startsWith('.') && candidate.endsWith('.json'),
    )) {
      let text: string;
      try {
        text = await readFile(path.join(outbox, name), 'utf8');
      } catch (cause) {
        if (SessionArtifactContent.isMissing(cause)) {
          continue;
        }
        return undefined;
      }
      for (const [hash] of text.matchAll(hashInText)) {
        hashes.add(hash);
      }
    }
    return hashes;
  }

  private static async ageMs(file: string): Promise<number> {
    const modified = await stat(file).then(
      (stats) => stats.mtimeMs,
      () => Number.POSITIVE_INFINITY,
    );
    return Date.now() - modified;
  }

  private static async remove(file: string): Promise<boolean> {
    try {
      await unlink(file);
      return true;
    } catch (cause) {
      if (SessionArtifactContent.isMissing(cause)) {
        return false;
      }
      throw cause;
    }
  }

  private static isMissing(cause: unknown): boolean {
    return cause instanceof Error && 'code' in cause && cause.code === 'ENOENT';
  }
}
