import { AskRedirectReason } from '#src/services/ask-redirect/ask-redirect-reason.js';

/** The text that redirects `AskUserQuestion` to `ask_human`, worded as the hooks word it. */
export const askRedirectText: () => string =
  AskRedirectReason.text.bind(AskRedirectReason);
