import { describe, expect, it } from 'vitest';
import { SampleNeedsYouItems } from '#lib/needs-you/__tests__/support/sample-needs-you-items.ts';
import { NeedsYouLink } from '#lib/needs-you/needs-you-link.ts';

describe('NeedsYouLink', () => {
  it('sends an agent item to its session', () => {
    const asked = SampleNeedsYouItems.open({
      id: 'aaaaaaaa-0000-4000-8000-000000000001',
      openedAt: '2026-11-27T12:00:00.000Z',
    });

    expect(NeedsYouLink.href(asked)).toBe(
      '/agents?reportedBy=2f0f6d1e-0000-4c1a-9a51-2f1f6a3c0099&session=session-1234567890',
    );
    expect(NeedsYouLink.label(asked)).toBe('Go to session');
  });

  it('sends an orphaned objective to its row on the objectives panel', () => {
    const orphaned = SampleNeedsYouItems.orphaned({
      id: 'aaaaaaaa-0000-4000-8000-000000000004',
      openedAt: '2026-11-27T12:10:00.000Z',
      nodeId: 'PVTI_a b',
    });

    expect(NeedsYouLink.href(orphaned)).toBe('/#orphan-PVTI_a%20b');
    expect(NeedsYouLink.label(orphaned)).toBe('Go to objective');
  });
});

describe('NeedsYouLink for a mention', () => {
  it('sends a mention to the comment on its provider, in a new tab', () => {
    const mentioned = SampleNeedsYouItems.mention({
      id: 'aaaaaaaa-0000-4000-8000-000000000020',
      openedAt: '2026-12-01T12:10:00.000Z',
    });

    expect(NeedsYouLink.href(mentioned)).toBe(
      'https://github.com/acme-widgets/storefront/issues/3#issuecomment-1',
    );
    expect(NeedsYouLink.label(mentioned)).toBe('Open on GitHub');
    expect(NeedsYouLink.external(mentioned)).toBe(true);
  });

  it('sends a major break to its failing run on GitHub, in a new tab', () => {
    const broken = SampleNeedsYouItems.majorBreak({
      id: 'aaaaaaaa-0000-4000-8000-000000000010',
      openedAt: '2026-12-01T12:10:00.000Z',
    });

    expect(NeedsYouLink.href(broken)).toBe(
      'https://github.com/acme/lps-api/actions/runs/41',
    );
    expect(NeedsYouLink.label(broken)).toBe('Open run #41 on main');
    expect(NeedsYouLink.external(broken)).toBe(true);
  });

  it('sends a due Jira issue to its page on the Jira site, in a new tab', () => {
    const due = SampleNeedsYouItems.jiraDue({
      id: 'aaaaaaaa-0000-4000-8000-000000000009',
      openedAt: '2026-11-27T12:10:00.000Z',
      dueDate: '2026-11-30',
    });

    expect(NeedsYouLink.href(due)).toBe(
      'https://example.atlassian.net/browse/DL-10',
    );
    expect(NeedsYouLink.label(due)).toBe('Open in Jira');
    expect(NeedsYouLink.external(due)).toBe(true);
    expect(
      NeedsYouLink.external(
        SampleNeedsYouItems.open({
          id: 'a',
          openedAt: '2026-11-27T12:00:00.000Z',
        }),
      ),
    ).toBe(false);
  });
});

describe('NeedsYouLink for an artifact to look at', () => {
  it('sends the card to the artifact’s own page in the same tab', () => {
    const card = SampleNeedsYouItems.artifactToLookAt({
      id: 'aaaaaaaa-0000-4000-8000-000000000030',
      openedAt: '2026-12-01T12:10:00.000Z',
      artifactId: 'f0000000-0000-4000-8000-000000000009',
    });

    expect(NeedsYouLink.href(card)).toBe(
      '/artifacts/f0000000-0000-4000-8000-000000000009',
    );
    expect(NeedsYouLink.label(card)).toBe('Open artifact');
    expect(NeedsYouLink.external(card)).toBe(false);
  });
});
