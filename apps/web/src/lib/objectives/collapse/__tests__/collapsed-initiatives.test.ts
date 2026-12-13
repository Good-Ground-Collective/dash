import { describe, expect, it } from 'vitest';
import { CollapsedInitiatives } from '#lib/objectives/collapse/collapsed-initiatives.ts';

describe('CollapsedInitiatives', () => {
  it('starts with every initiative expanded', () => {
    expect(new CollapsedInitiatives().isCollapsed('I_1')).toBe(false);
  });

  it('collapses an initiative and expands it again', () => {
    const collapsed = new CollapsedInitiatives().toggled('I_1');

    expect(collapsed.isCollapsed('I_1')).toBe(true);
    expect(collapsed.ids).toEqual(['I_1']);
    expect(collapsed.toggled('I_1').isCollapsed('I_1')).toBe(false);
  });
});
