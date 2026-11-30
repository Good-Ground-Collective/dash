import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import { SampleNeedsYouItems } from '#lib/needs-you/__tests__/support/sample-needs-you-items.ts';
import type { NeedsYouItem } from '#lib/needs-you/needs-you-contracts.ts';
import NeedsYouItemMark from '#lib/needs-you-ui/NeedsYouItemMark.svelte';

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
