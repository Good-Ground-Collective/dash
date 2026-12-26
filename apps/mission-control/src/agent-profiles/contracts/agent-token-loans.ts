import { z } from 'zod';

const agentTokenLoanSchema = z.object({
  claudeTokenId: z.uuid(),
  pinned: z
    .boolean()
    .describe(
      'Whether runs of the agent use this token ahead of the others while it is not broken and still opens. While Claude is rejecting it for having reached a limit, another lent token that is not broken and still opens is used instead until the limit resets; with none, the agent’s runs wait until then.',
    ),
});

export type AgentTokenLoan = z.infer<typeof agentTokenLoanSchema>;

export const agentTokenLoansSchema = z.object({
  tokens: z
    .array(agentTokenLoanSchema)
    .refine(
      (loans) =>
        new Set(loans.map(({ claudeTokenId }) => claudeTokenId)).size ===
        loans.length,
      'each token is listed once',
    )
    .refine(
      (loans) => loans.filter(({ pinned }) => pinned).length <= 1,
      'at most one token is pinned',
    )
    .describe(
      "Every Claude token the signed-in person lends the agent, each theirs and listed once. It replaces the tokens they lent before and leaves other people's loans; an empty list takes all of theirs back.",
    ),
});
