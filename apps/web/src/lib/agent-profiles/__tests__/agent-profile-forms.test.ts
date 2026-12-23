import { describe, expect, it } from 'vitest';
import { AgentProfileForms } from '#lib/agent-profiles/agent-profile-forms.ts';

describe('AgentProfileForms', () => {
  it('reads a persona’s line breaks as single characters', () => {
    const data = new FormData();
    data.set('name', 'Night shift');
    data.set('persona', 'Be brief.\r\nAsk.');

    expect(AgentProfileForms.details(data)?.persona).toBe('Be brief.\nAsk.');
  });
});
