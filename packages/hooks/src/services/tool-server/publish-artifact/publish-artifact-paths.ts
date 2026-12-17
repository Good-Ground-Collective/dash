import path from 'node:path';

import { RelativeArtifactPathError } from '#src/services/tool-server/tool-server-errors.js';

/** Turns the file paths of a `publish_artifact` call into absolute ones, against the folder the hook says the agent works in. */
export class PublishArtifactPaths {
  /** The absolute path. The server's own folder is never used: a relative path with no absolute working directory to resolve it against throws. */
  static resolve(props: { path: string; cwd: string | undefined }): string {
    if (path.isAbsolute(props.path)) {
      return props.path;
    }
    if (props.cwd === undefined || !path.isAbsolute(props.cwd)) {
      throw new RelativeArtifactPathError({ path: props.path });
    }

    return path.resolve(props.cwd, props.path);
  }
}
