import { z } from 'zod';

const runnerEnvironmentSchema = z
  .object({
    AGENTIC_STATE_DIR: z
      .string()
      .startsWith('/')
      .describe("The folder holding every session's mailbox."),
  })
  .transform((environment) => ({
    mailboxRoot: environment.AGENTIC_STATE_DIR,
  }));

/** What the daemon passes this runner through its environment, parsed once. */
export const runnerEnvironment = runnerEnvironmentSchema.parse(process.env);
