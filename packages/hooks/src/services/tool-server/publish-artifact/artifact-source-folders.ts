import { realpathSync } from 'node:fs';
import path from 'node:path';

import { z } from 'zod';

import { ArtifactSourceAllowance } from '#src/services/tool-server/publish-artifact/artifact-source-allowance.js';
import { WorkspaceProbe } from '#src/services/workspace-probe/workspace-probe.js';

const artifactSourceFoldersPropsSchema = z.object({
  homeFolder: z.string(),
  temporaryFolders: z.array(z.string()),
});

export type ArtifactSourceFoldersProps = z.input<
  typeof artifactSourceFoldersPropsSchema
>;

/**
 * Works out where a `publish_artifact` call may publish from: the working folder it was made
 * in, the top folder of the git checkout that contains it, and the temporary folders. The
 * working folder, the checkout and a temporary folder are left out when they are the home
 * folder or contain it, because they would let in everything the limit keeps out. With no
 * usable working folder, only the temporary folders count. A folder that does not exist, or
 * a temporary folder that is not an absolute path, counts for nothing. When the home folder
 * is not an absolute path it cannot be told which folders contain it, so no folder counts
 * and every file is refused.
 */
export class ArtifactSourceFolders {
  private readonly homeFolder: string | undefined;
  private readonly temporaryFolders: string[];

  constructor(props: ArtifactSourceFoldersProps) {
    const valid = artifactSourceFoldersPropsSchema.parse(props);

    this.homeFolder = path.isAbsolute(valid.homeFolder)
      ? valid.homeFolder
      : undefined;
    this.temporaryFolders = valid.temporaryFolders.filter((folder) =>
      path.isAbsolute(folder),
    );
  }

  forWorkingFolder(cwd: string | undefined): ArtifactSourceAllowance {
    if (this.homeFolder === undefined) {
      return new ArtifactSourceAllowance({
        allowedFolders: [],
        homeOrAboveFolders: [],
        homeKnown: false,
      });
    }

    const home = ArtifactSourceFolders.real(this.homeFolder) ?? this.homeFolder;
    const candidates = [
      ...new Set([
        ...ArtifactSourceFolders.projectFolders(cwd),
        ...this.temporaryFolders.flatMap(
          (folder) => ArtifactSourceFolders.real(folder) ?? [],
        ),
      ]),
    ];
    const unusable = candidates.filter((folder) =>
      ArtifactSourceAllowance.contains(folder, home),
    );

    return new ArtifactSourceAllowance({
      allowedFolders: candidates.filter((folder) => !unusable.includes(folder)),
      homeOrAboveFolders: unusable,
    });
  }

  private static projectFolders(cwd: string | undefined): string[] {
    const working =
      cwd !== undefined && path.isAbsolute(cwd)
        ? ArtifactSourceFolders.real(cwd)
        : undefined;

    if (working === undefined) {
      return [];
    }

    const checkout = WorkspaceProbe.checkoutRoot(working);

    return [
      ...new Set(checkout === undefined ? [working] : [working, checkout]),
    ];
  }

  private static real(folder: string): string | undefined {
    try {
      return realpathSync(folder);
    } catch {
      return undefined;
    }
  }
}
