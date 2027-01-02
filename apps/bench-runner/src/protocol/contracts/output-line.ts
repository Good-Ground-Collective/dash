import type { ArtifactLine } from '#src/protocol/contracts/artifact-line.schema.ts';
import type { IdleLine } from '#src/protocol/contracts/chat/idle-line.schema.ts';
import type { MessageAckLine } from '#src/protocol/contracts/chat/message-ack-line.schema.ts';
import type { MessagesWantedLine } from '#src/protocol/contracts/chat/messages-wanted-line.schema.ts';
import type { PermissionSettledLine } from '#src/protocol/contracts/permission-settled-line.schema.ts';
import type { PermissionWaitingLine } from '#src/protocol/contracts/permission-waiting-line.schema.ts';
import type { RateLimitLine } from '#src/protocol/contracts/rate-limit-line.schema.ts';
import type { ReadyLine } from '#src/protocol/contracts/ready-line.schema.ts';
import type { RestrictionAppliedLine } from '#src/protocol/contracts/restriction/restriction-applied-line.schema.ts';
import type { ResultLine } from '#src/protocol/contracts/result-line.schema.ts';
import type { SessionLine } from '#src/protocol/contracts/session-line.schema.ts';
import type { SessionOptionsLine } from '#src/protocol/contracts/session-options/session-options-line.schema.ts';
import type { TextDeltaLine } from '#src/protocol/contracts/chat/text-delta-line.schema.ts';
import type { TextLine } from '#src/protocol/contracts/chat/text-line.schema.ts';
import type { ToolLine } from '#src/protocol/contracts/chat/tool-line.schema.ts';
import type { TurnEndLine } from '#src/protocol/contracts/chat/turn-end-line.schema.ts';
import type { TurnStartLine } from '#src/protocol/contracts/chat/turn-start-line.schema.ts';

/** Every line the runner may write on stdout. */
export type OutputLine =
  | ReadyLine
  | RestrictionAppliedLine
  | SessionLine
  | SessionOptionsLine
  | RateLimitLine
  | PermissionWaitingLine
  | PermissionSettledLine
  | ArtifactLine
  | ResultLine
  | TextDeltaLine
  | TextLine
  | ToolLine
  | TurnStartLine
  | TurnEndLine
  | IdleLine
  | MessageAckLine
  | MessagesWantedLine;
