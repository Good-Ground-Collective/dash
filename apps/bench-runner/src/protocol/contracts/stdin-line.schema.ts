import { z } from 'zod';

import { cancelLineSchema } from '#src/protocol/contracts/cancel-line.schema.ts';
import { interruptLineSchema } from '#src/protocol/contracts/chat/interrupt-line.schema.ts';
import { messageLineSchema } from '#src/protocol/contracts/chat/message-line.schema.ts';
import { messagesDoneLineSchema } from '#src/protocol/contracts/chat/messages-done-line.schema.ts';
import { pauseLineSchema } from '#src/protocol/contracts/mission/pause-line.schema.ts';
import { resumeLineSchema } from '#src/protocol/contracts/mission/resume-line.schema.ts';
import { stopLineSchema } from '#src/protocol/contracts/mission/stop-line.schema.ts';

/** Every line the daemon may write on stdin after the start line. */
export const stdinLineSchema = z.discriminatedUnion('type', [
  cancelLineSchema,
  messageLineSchema,
  interruptLineSchema,
  messagesDoneLineSchema,
  pauseLineSchema,
  resumeLineSchema,
  stopLineSchema,
]);

export type StdinLine = z.infer<typeof stdinLineSchema>;
