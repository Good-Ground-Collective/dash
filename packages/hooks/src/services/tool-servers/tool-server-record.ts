import { z } from 'zod';

/** What `tool-servers/<claude pid>.json` holds: which Dash tool server serves which Claude Code process. */
export const toolServerRecordSchema = z.object({
  claudePid: z
    .int()
    .positive()
    .describe('The Claude Code process the server serves.'),
  serverPid: z.int().positive().describe("The tool server's own process ID."),
  startedAt: z.iso.datetime().describe('When the tool server process started.'),
});

export type ToolServerRecord = z.output<typeof toolServerRecordSchema>;
