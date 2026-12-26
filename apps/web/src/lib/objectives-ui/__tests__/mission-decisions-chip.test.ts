import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import MissionDecisionsChip from '#lib/objectives-ui/MissionDecisionsChip.svelte';

class Drawing {
  static chip(count: number): string {
    return render(MissionDecisionsChip, { props: { count } }).body;
  }
}

describe('MissionDecisionsChip', () => {
  it('is not drawn when nothing waits', () => {
    const html = Drawing.chip(0);

    expect(html).not.toContain('data-part="mission-decisions-chip"');
  });

  it('says how many decisions wait and links to the panel', () => {
    const html = Drawing.chip(2);

    expect(html).toMatch(
      /<a[^>]*href="#mission-decisions"[^>]*data-part="mission-decisions-chip"/u,
    );
    expect(html).toContain('2 decisions waiting');
  });

  it('says one decision for a single one', () => {
    const html = Drawing.chip(1);

    expect(html).toContain('1 decision waiting');
  });
});
