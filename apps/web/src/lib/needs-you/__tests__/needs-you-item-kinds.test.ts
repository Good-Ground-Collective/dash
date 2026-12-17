import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import { SampleNeedsYouItems } from '#lib/needs-you/__tests__/support/sample-needs-you-items.ts';
import type { NeedsYouItem } from '#lib/needs-you/needs-you-contracts.ts';
import NeedsYouItemMark from '#lib/needs-you-ui/NeedsYouItemMark.svelte';
import RowHarness from '#lib/needs-you/__tests__/support/RowHarness.svelte';
import type { NeedsYouFeed } from '#lib/needs-you/live-needs-you.ts';

class Rendered {
  static html(item: NeedsYouItem): string {
    return render(NeedsYouItemMark, { props: { item } }).body;
  }
}

const openedAt = '2026-11-30T09:00:00.000Z';

describe('NeedsYouItemMark by item kind', () => {
  it('draws a decorative Jira mark, not the empty slot, for a due Jira issue', () => {
    const html = Rendered.html(
      SampleNeedsYouItems.jiraDue({
        id: 'aaaaaaaa-0000-4000-8000-000000000009',
        openedAt,
        dueDate: '2026-12-02',
      }),
    );

    expect(html).toContain('class="jira-mark');
    expect(html).toContain('aria-hidden="true"');
    expect(html).not.toContain('sprite-slot');
    expect(html).not.toMatch(/#[0-9a-f]{3,8}\b/iu);
  });

  it('keeps the empty slot for an objective', () => {
    const html = Rendered.html(
      SampleNeedsYouItems.orphaned({
        id: 'aaaaaaaa-0000-4000-8000-000000000004',
        openedAt,
      }),
    );

    expect(html).toContain('sprite-slot');
    expect(html).not.toContain('jira-mark');
  });

  it('keeps the agent sprite for an agent', () => {
    const html = Rendered.html(
      SampleNeedsYouItems.open({
        id: 'aaaaaaaa-0000-4000-8000-000000000001',
        openedAt,
      }),
    );

    expect(html).not.toContain('sprite-slot');
    expect(html).not.toContain('jira-mark');
    expect(html).toContain('<svg');
  });
});

class RenderedRow {
  static html(item: NeedsYouItem): string {
    const feed: NeedsYouFeed = {
      items: [item],
      where: () => null,
      reset: () => {},
      lostSession: () => null,
      dismiss: async () => {},
      dismissMention: async () => {},
      dismissArtifactCard: async () => {},
      watchArtifactOpen: () => () => {},
      answer: async () => {},
      start: () => () => {},
    };
    return render(RowHarness, { props: { item, feed } }).body;
  }
}

const rowOpenedAt = '2026-12-01T12:10:00.000Z';

describe('NeedsYouItemRow dismissing', () => {
  it('offers Dismiss on a mention', () => {
    const html = RenderedRow.html(
      SampleNeedsYouItems.mention({
        id: 'aaaaaaaa-0000-4000-8000-000000000020',
        openedAt: rowOpenedAt,
      }),
    );

    expect(html).toContain('Mentioned by');
    expect(html).toMatch(
      /<button[^>]*class="[^"]*dismiss[^"]*"[^>]*>\s*Dismiss/u,
    );
  });

  it('offers Dismiss, saying the agent is not answered, on a permission request', () => {
    const html = RenderedRow.html(
      SampleNeedsYouItems.open({
        id: 'aaaaaaaa-0000-4000-8000-000000000001',
        openedAt: rowOpenedAt,
      }),
    );

    expect(html).toMatch(
      /<button[^>]*class="[^"]*dismiss[^"]*"[^>]*>\s*Dismiss/u,
    );
    expect(html).toContain('Your agent isn’t answered.');
  });

  it.each([
    [
      'a question asked through the mailbox',
      SampleNeedsYouItems.question({
        id: 'aaaaaaaa-0000-4000-8000-000000000002',
        openedAt: rowOpenedAt,
      }),
    ],
    [
      'a major break',
      SampleNeedsYouItems.majorBreak({
        id: 'aaaaaaaa-0000-4000-8000-000000000010',
        openedAt: rowOpenedAt,
      }),
    ],
  ])('offers no Dismiss on %s', (_kind, item) => {
    expect(RenderedRow.html(item)).not.toContain('Dismiss');
  });
});

describe('NeedsYouItemRow for an artifact to look at', () => {
  const card = SampleNeedsYouItems.artifactToLookAt({
    id: 'aaaaaaaa-0000-4000-8000-000000000030',
    openedAt: rowOpenedAt,
    artifactId: 'f0000000-0000-4000-8000-000000000009',
    title: 'Dense <b>table</b>',
  });

  it('shows the title as text, the agent, the thumbnail and a link to the artifact’s page', () => {
    const html = RenderedRow.html(card);

    expect(html).toContain('Dense &lt;b>table&lt;/b>');
    expect(html).toContain('layout-bot');
    expect(html).toContain('src="https://thumbnails.example.test/t/card.png"');
    expect(html).toMatch(
      /<a[^>]*href="\/artifacts\/f0000000-0000-4000-8000-000000000009"[^>]*>\s*Open artifact/u,
    );
  });

  it('opens the artifact in the same tab and offers Dismiss without a note about an agent', () => {
    const html = RenderedRow.html(card);

    expect(html).not.toContain('target="_blank"');
    expect(html).toMatch(
      /<button[^>]*class="[^"]*dismiss[^"]*"[^>]*>\s*Dismiss/u,
    );
    expect(html).not.toContain('Your agent isn’t answered.');
  });

  it('draws no image while the thumbnail is not rendered', () => {
    const html = RenderedRow.html({ ...card, thumbnailUrl: null });

    expect(html).toContain('artifact-card-thumbnail');
    expect(html).not.toContain('<img');
  });
});
