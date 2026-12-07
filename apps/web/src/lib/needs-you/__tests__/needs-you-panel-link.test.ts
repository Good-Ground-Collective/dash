import { describe, expect, it } from 'vitest';
import { AgentSessionLink } from '#lib/agents/agent-session-link.ts';
import { NeedsYouPanelLink } from '#lib/needs-you/needs-you-panel-link.ts';

describe('NeedsYouPanelLink', () => {
  it('is requested by needsYou=open', () => {
    expect(
      NeedsYouPanelLink.requested(new URLSearchParams('needsYou=open')),
    ).toBe(true);
  });

  it('links to the home page with the panel requested', () => {
    const [, query] = NeedsYouPanelLink.href().split('?');

    expect(NeedsYouPanelLink.requested(new URLSearchParams(query))).toBe(true);
  });

  it.each(['', 'needsYou=closed', 'other=open'])(
    'is not requested by %j',
    (query) => {
      expect(NeedsYouPanelLink.requested(new URLSearchParams(query))).toBe(
        false,
      );
    },
  );

  it('leaves the session focus of a push url to the Agents page', () => {
    const search = new URLSearchParams(
      'reportedBy=r1&session=s1&needsYou=open',
    );

    expect(NeedsYouPanelLink.requested(search)).toBe(true);
    expect(AgentSessionLink.focusedKey(search)).toBe(
      AgentSessionLink.focusedKey(
        new URLSearchParams(
          AgentSessionLink.href({ reportedBy: 'r1', sessionId: 's1' }).split(
            '?',
          )[1],
        ),
      ),
    );
  });
});
