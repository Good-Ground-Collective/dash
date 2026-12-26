import { describe, expect, it } from 'vitest';
import { ChatSpeakers } from '#lib/tasks/chat/stream/chat-speakers.ts';

describe('ChatSpeakers', () => {
  it('shows a named agent by its name and hue', () => {
    expect(
      ChatSpeakers.of({
        agentName: 'Ada',
        agentHue: 'teal',
        benchName: 'Studio Mac',
      }),
    ).toEqual({ name: 'Ada', hue: 'teal' });
  });

  it('falls back to the bench in neutral for an agent with no name', () => {
    expect(
      ChatSpeakers.of({
        agentName: null,
        agentHue: 'teal',
        benchName: 'Studio Mac',
      }),
    ).toEqual({ name: 'Studio Mac', hue: 'neutral' });
  });
});
