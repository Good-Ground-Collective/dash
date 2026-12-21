import type { ArtifactLine } from '#src/protocol/artifact-line.schema.ts';
import type { PermissionSettledLine } from '#src/protocol/permission-settled-line.schema.ts';
import type { PermissionWaitingLine } from '#src/protocol/permission-waiting-line.schema.ts';
import type { ReadyLine } from '#src/protocol/ready-line.schema.ts';
import type { ResultLine } from '#src/protocol/result-line.schema.ts';
import type { SessionLine } from '#src/protocol/session-line.schema.ts';

/** Every line the runner may write on stdout. */
export type OutputLine =
  | ReadyLine
  | SessionLine
  | PermissionWaitingLine
  | PermissionSettledLine
  | ArtifactLine
  | ResultLine;
