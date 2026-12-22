import { z } from 'zod';

const actionUrl = z
  .string()
  .min(1)
  .max(2048)
  .regex(/^https:\/\/[A-Za-z0-9\[][!-~]*$/);

/** The one to four pages an `agent.question` asks the person to open, each a short label and an absolute `https` URL. */
export const agentQuestionActions = z
  .array(
    z.object({
      label: z
        .string()
        .min(1)
        .max(60)
        .describe(
          'What the person does there, as a short button label, such as "Open thread on #1085".',
        ),
      url: actionUrl.describe(
        'An absolute `https` URL, opened in a new tab. It only opens a page and never answers the question.',
      ),
    }),
  )
  .min(1)
  .max(4);
