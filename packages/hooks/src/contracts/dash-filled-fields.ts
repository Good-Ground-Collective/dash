import { z } from 'zod';

const filledInByDash = "Filled in by Dash's hook when it runs. Leave it out.";

/** The fields a Dash hook adds to every call, so a call is filed under the session, agent and folder it came from. The tool schemas would otherwise drop them. */
export const dashFilledFields = {
  sessionId: z.string().min(1).max(256).optional().describe(filledInByDash),
  agentId: z.string().min(1).max(256).optional().describe(filledInByDash),
  agentType: z.string().min(1).max(256).optional().describe(filledInByDash),
  cwd: z.string().min(1).max(1024).optional().describe(filledInByDash),
};
