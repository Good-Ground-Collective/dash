import { lstat, realpath } from 'node:fs/promises';
import path from 'node:path';

import { z } from 'zod';

import { OutsideArtifactFoldersError } from '#src/services/tool-server/tool-server-errors.js';

const artifactSourceAllowancePropsSchema = z.object({
  allowedFolders: z
    .array(z.string().startsWith('/'))
    .describe('Real folders, with symlinks resolved.'),
  homeOrAboveFolders: z
    .array(z.string().startsWith('/'))
    .describe(
      'Folders that would have been allowed but are the home folder or contain it, named in the refusal.',
    ),
  homeKnown: z
    .boolean()
    .default(true)
    .describe(
      'False when the home folder could not be told, so no folder was allowed and the refusal says so.',
    ),
});

export type ArtifactSourceAllowanceProps = z.input<
  typeof artifactSourceAllowancePropsSchema
>;

const missingErrorSchema = z.object({ code: z.enum(['ENOENT', 'ENOTDIR']) });

/**
 * The folders one `publish_artifact` call may publish from, and the check of a file against
 * them. A file is judged by where it really is, with every symlink in its path followed, so a
 * link that leads out of the folders is outside. A file that does not exist is judged by the
 * nearest folder above it that does, so a missing file outside the folders is refused exactly
 * like one that is there, and a missing file inside them is left for the content check to
 * report. A link that leads nowhere cannot be placed, so it is refused.
 */
export class ArtifactSourceAllowance {
  private readonly allowedFolders: string[];
  private readonly homeOrAboveFolders: string[];
  private readonly homeKnown: boolean;

  constructor(props: ArtifactSourceAllowanceProps) {
    const valid = artifactSourceAllowancePropsSchema.parse(props);

    this.allowedFolders = valid.allowedFolders;
    this.homeOrAboveFolders = valid.homeOrAboveFolders;
    this.homeKnown = valid.homeKnown;
  }

  /**
   * The path to read the file from: its real path when it exists, which is the one that was
   * checked, and `resolved` without its `..` segments when it does not exist. `given` is the
   * file as the agent wrote it and `resolved` is the same file made absolute; the refusal
   * names `given`. Throws `OutsideArtifactFoldersError` for a file outside the folders, and
   * for one whose place cannot be told, such as a link that leads nowhere.
   */
  async pathToRead(props: {
    given: string;
    resolved: string;
  }): Promise<string> {
    const { given, resolved } = props;
    const target = path.resolve(resolved);
    const placed = await ArtifactSourceAllowance.place(target);

    if (
      placed !== undefined &&
      this.allowedFolders.some((folder) =>
        ArtifactSourceAllowance.contains(folder, placed.real),
      )
    ) {
      return placed.exists ? placed.real : target;
    }

    throw new OutsideArtifactFoldersError({
      file: given,
      allowedFolders: this.allowedFolders,
      homeOrAboveFolders: this.homeOrAboveFolders,
      homeKnown: this.homeKnown,
    });
  }

  /** True when `target` is `folder` or inside it. A sibling that shares a name prefix is not inside. */
  static contains(folder: string, target: string): boolean {
    const relative = path.relative(folder, target);

    return (
      relative === '' ||
      (relative !== '..' &&
        !relative.startsWith(`..${path.sep}`) &&
        !path.isAbsolute(relative))
    );
  }

  private static async place(
    target: string,
  ): Promise<{ real: string; exists: boolean } | undefined> {
    const tail: string[] = [];

    for (let current = target; ; current = path.dirname(current)) {
      try {
        const real = await realpath(current);
        return { real: path.join(real, ...tail), exists: tail.length === 0 };
      } catch (cause) {
        if (!ArtifactSourceAllowance.isMissing(cause)) {
          return undefined;
        }
        if (
          await lstat(current).then(
            () => true,
            () => false,
          )
        ) {
          return undefined;
        }
        if (path.dirname(current) === current) {
          return undefined;
        }
        tail.unshift(path.basename(current));
      }
    }
  }

  private static isMissing(cause: unknown): boolean {
    return missingErrorSchema.safeParse(cause).success;
  }
}
