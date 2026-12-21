import { describe, expect, it } from 'vitest';

import { AskRedirectReason } from '#src/services/ask-redirect/ask-redirect-reason.js';
import { askRedirectText } from '#src/services/ask-redirect/ask-redirect-text.js';

describe('askRedirectText', () => {
  it('is the text the task runtime hands to a task session', () => {
    expect(askRedirectText()).toBe(AskRedirectReason.text());
  });
});
