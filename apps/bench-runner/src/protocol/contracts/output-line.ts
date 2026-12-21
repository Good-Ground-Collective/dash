import type { ArtifactLine } from '#src/protocol/contracts/artifact-line.schema.ts';
import type { PermissionSettledLine } from '#src/protocol/contracts/permission-settled-line.schema.ts';
import type { PermissionWaitingLine } from '#src/protocol/contracts/permission-waiting-line.schema.ts';
import type { ReadyLine } from '#src/protocol/contracts/ready-line.schema.ts';
import type { ResultLine } from '#src/protocol/contracts/result-line.schema.ts';
import type { SessionLine } from '#src/protocol/contracts/session-line.schema.ts';

/** Every line the runner may write on stdout. */
export type OutputLine =
  | ReadyLine
  | SessionLine
  | PermissionWaitingLine
  | PermissionSettledLine
  | ArtifactLine
  | ResultLine;
