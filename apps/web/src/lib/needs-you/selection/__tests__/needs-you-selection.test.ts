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

describe('NeedsYouSelection questions', () => {
  it('lists every open question, one card each, items in the order shown and newest question first within one', () => {
    const older = SampleNeedsYouItems.question({
      id: 'aaaaaaaa-0000-4000-8000-000000000007',
      openedAt: '2026-11-27T08:00:00Z',
      questionIds: ['c0000000-0000-4000-8000-000000000071'],
    });
    const newer = SampleNeedsYouItems.question({
      id: 'aaaaaaaa-0000-4000-8000-000000000008',
      openedAt: '2026-11-27T09:00:00Z',
      questionIds: [
        'c0000000-0000-4000-8000-000000000082',
        'c0000000-0000-4000-8000-000000000081',
      ],
    });
    const answered = SampleNeedsYouItems.open({
      id: 'aaaaaaaa-0000-4000-8000-000000000009',
      openedAt: '2026-11-27T10:00:00Z',
    });

    const selection = new NeedsYouSelection({
      items: OpenNeedsYouItems.of([older, question, newer, answered, broken])
        .items,
    });

    expect(
      selection.questions.map((card) => [card.item.id, card.ask.questionId]),
    ).toEqual([
      [newer.id, 'c0000000-0000-4000-8000-000000000082'],
      [newer.id, 'c0000000-0000-4000-8000-000000000081'],
      [older.id, 'c0000000-0000-4000-8000-000000000071'],
    ]);
    expect(selection.count).toBe(5);
  });

  it('has no cards when no item carries an open question', () => {
    expect(new NeedsYouSelection({ items }).questions).toEqual([]);
  });
});

describe('NeedsYouSelection artifacts to look at', () => {
  const card = SampleNeedsYouItems.artifactToLookAt({
    id: 'aaaaaaaa-0000-4000-8000-000000000041',
    openedAt: '2026-11-27T13:00:00Z',
  });
  const otherCard = SampleNeedsYouItems.artifactToLookAt({
    id: 'aaaaaaaa-0000-4000-8000-000000000042',
    openedAt: '2026-11-27T14:00:00Z',
  });

  it('holds only cards without counting them when nothing else waits', () => {
    const selection = new NeedsYouSelection({
      items: OpenNeedsYouItems.of([card, otherCard]).items,
    });

    expect(selection.toLookAt.map(({ id }) => id)).toEqual([
      otherCard.id,
      card.id,
    ]);
    expect(selection.items).toEqual([]);
    expect(selection.count).toBe(0);
    expect(selection.questions).toEqual([]);
  });

  it('keeps the cards apart from what waits, and leaves them out of the count', () => {
    const selection = new NeedsYouSelection({
      items: OpenNeedsYouItems.of([card, question, broken]).items,
    });

    expect(selection.items.map(({ id }) => id)).toEqual([
      broken.id,
      question.id,
    ]);
    expect(selection.toLookAt.map(({ id }) => id)).toEqual([card.id]);
    expect(selection.count).toBe(2);
  });

  it('has no cards to look at when none is open', () => {
    expect(new NeedsYouSelection({ items }).toLookAt).toEqual([]);
  });
});
