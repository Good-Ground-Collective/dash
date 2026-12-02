import { describe, expect, it } from 'vitest';
import { SampleNeedsYouItems } from '#lib/needs-you/__tests__/support/sample-needs-you-items.ts';
import { NeedsYouSelection } from '#lib/needs-you/selection/needs-you-selection.ts';
import { OpenNeedsYouItems } from '#lib/needs-you/open-needs-you-items.ts';

const question = SampleNeedsYouItems.open({
  id: 'aaaaaaaa-0000-4000-8000-000000000001',
  openedAt: '2026-11-27T11:00:00Z',
});
const lost = SampleNeedsYouItems.stopped({
  id: 'aaaaaaaa-0000-4000-8000-000000000002',
  openedAt: '2026-11-27T10:00:00Z',
});
const broken = SampleNeedsYouItems.majorBreak({
  id: 'aaaaaaaa-0000-4000-8000-000000000003',
  openedAt: '2026-11-27T12:00:00Z',
});
const orphaned = SampleNeedsYouItems.orphaned({
  id: 'aaaaaaaa-0000-4000-8000-000000000004',
  openedAt: '2026-11-27T09:00:00Z',
});

const items = OpenNeedsYouItems.of([question, lost, broken, orphaned]).items;

describe('NeedsYouSelection', () => {
  it('holds an agent question and a broken workflow, newest first', () => {
    const selection = new NeedsYouSelection({
      items: OpenNeedsYouItems.of([question, broken]).items,
    });

    expect(selection.count).toBe(2);
    expect(selection.items.map(({ id }) => id)).toEqual([
      broken.id,
      question.id,
    ]);
  });

  it('leaves out an agent that stopped responding, which the Agents page keeps', () => {
    const selection = new NeedsYouSelection({ items });

    expect(selection.items.map(({ kind }) => kind)).not.toContain(
      'stopped_responding',
    );
    expect(selection.count).toBe(3);
  });

  it('keeps the other items Mission Control raises for the person', () => {
    const selection = new NeedsYouSelection({ items });

    expect(selection.items.map(({ kind }) => kind)).toEqual([
      'major_break',
      'needs_input',
      'orphaned_objective',
    ]);
  });

  it('counts a mention with the rest and orders mentions by urgency', () => {
    const calm = SampleNeedsYouItems.mention({
      id: 'aaaaaaaa-0000-4000-8000-000000000005',
      openedAt: '2026-11-27T13:00:00Z',
      urgency: 2,
    });
    const urgent = SampleNeedsYouItems.mention({
      id: 'aaaaaaaa-0000-4000-8000-000000000006',
      openedAt: '2026-11-27T08:00:00Z',
      urgency: 5,
    });

    const selection = new NeedsYouSelection({
      items: OpenNeedsYouItems.of([calm, question, urgent]).items,
    });

    expect(selection.count).toBe(3);
    expect(selection.items.map(({ id }) => id)).toEqual([
      question.id,
      urgent.id,
      calm.id,
    ]);
  });

  it('is empty when nothing waits', () => {
    expect(new NeedsYouSelection({ items: [] }).count).toBe(0);
  });
});
