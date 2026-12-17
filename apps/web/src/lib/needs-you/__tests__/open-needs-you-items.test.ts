import { describe, expect, it } from 'vitest';
import { OpenNeedsYouItems } from '#lib/needs-you/open-needs-you-items.ts';
import { SampleNeedsYouItems } from '#lib/needs-you/__tests__/support/sample-needs-you-items.ts';

const older = SampleNeedsYouItems.open({
  id: 'aaaaaaaa-0000-4000-8000-000000000001',
  openedAt: '2026-11-27T12:00:00.000Z',
});
const newer = SampleNeedsYouItems.open({
  id: 'aaaaaaaa-0000-4000-8000-000000000002',
  openedAt: '2026-11-27T12:10:00.000Z',
});

describe('OpenNeedsYouItems', () => {
  it('lists the newest first and counts them', () => {
    const open = OpenNeedsYouItems.of([older, newer]);

    expect(open.items).toEqual([newer, older]);
    expect(open.count).toBe(2);
  });

  it('adds an opened item in order and does not double one it already has', () => {
    const open = OpenNeedsYouItems.of([older]).opened(newer).opened(newer);

    expect(open.items).toEqual([newer, older]);
  });

  it('removes a resolved item and ignores one it never had', () => {
    const open = OpenNeedsYouItems.of([older, newer]);

    expect(open.resolved(SampleNeedsYouItems.resolved(older)).items).toEqual([
      newer,
    ]);
    expect(
      OpenNeedsYouItems.of([newer]).resolved(
        SampleNeedsYouItems.resolved(older),
      ).items,
    ).toEqual([newer]);
  });

  it('leaves out items that are already resolved', () => {
    expect(
      OpenNeedsYouItems.of([SampleNeedsYouItems.resolved(older), newer]).items,
    ).toEqual([newer]);
  });

  it('returns a new list without changing the old one', () => {
    const before = OpenNeedsYouItems.of([older]);

    before.opened(newer);

    expect(before.count).toBe(1);
  });
});

describe('OpenNeedsYouItems for Jira issues', () => {
  it('lists Jira issues after the rest, overdue and due today before the later days of the week', () => {
    const thursday = SampleNeedsYouItems.jiraDue({
      id: 'aaaaaaaa-0000-4000-8000-0000000000a1',
      key: 'DL-12',
      openedAt: '2026-11-30T09:00:00.000Z',
      dueDate: '2026-12-03',
    });
    const overdue = SampleNeedsYouItems.jiraDue({
      id: 'aaaaaaaa-0000-4000-8000-0000000000a2',
      key: 'DL-10',
      openedAt: '2026-11-30T09:05:00.000Z',
      dueDate: '2026-11-27',
    });
    const today = SampleNeedsYouItems.jiraDue({
      id: 'aaaaaaaa-0000-4000-8000-0000000000a3',
      key: 'DL-11',
      openedAt: '2026-11-30T09:10:00.000Z',
      dueDate: '2026-11-30',
    });

    const open = OpenNeedsYouItems.of([thursday, newer, today, older, overdue]);

    expect(open.items).toEqual([newer, older, overdue, today, thursday]);
  });

  it('keeps a Jira issue whose due date changed in its new place, not doubled', () => {
    const early = SampleNeedsYouItems.jiraDue({
      id: 'aaaaaaaa-0000-4000-8000-0000000000a1',
      openedAt: '2026-11-30T09:00:00.000Z',
      dueDate: '2026-12-03',
    });
    const moved = {
      ...early,
      issue: { ...early.issue, dueDate: '2026-11-30' },
    };

    const open = OpenNeedsYouItems.of([early]).opened(moved);

    expect(open.items).toEqual([moved]);
  });
});

describe('OpenNeedsYouItems for mentions', () => {
  it('lists mentions after agents and objectives, most urgent first and newest first among equals, and before Jira issues', () => {
    const calm = SampleNeedsYouItems.mention({
      id: 'aaaaaaaa-0000-4000-8000-0000000000b1',
      openedAt: '2026-11-27T12:30:00.000Z',
      urgency: 2,
    });
    const urgent = SampleNeedsYouItems.mention({
      id: 'aaaaaaaa-0000-4000-8000-0000000000b2',
      openedAt: '2026-11-27T12:20:00.000Z',
      urgency: 5,
    });
    const urgentLater = SampleNeedsYouItems.mention({
      id: 'aaaaaaaa-0000-4000-8000-0000000000b3',
      openedAt: '2026-11-27T12:25:00.000Z',
      urgency: 5,
    });
    const due = SampleNeedsYouItems.jiraDue({
      id: 'aaaaaaaa-0000-4000-8000-0000000000b4',
      openedAt: '2026-11-27T12:00:00.000Z',
      dueDate: '2026-11-28',
    });

    const open = OpenNeedsYouItems.of([due, calm, urgent, older, urgentLater]);

    expect(open.items).toEqual([older, urgentLater, urgent, calm, due]);
  });
});

describe('OpenNeedsYouItems for artifacts to look at', () => {
  it('lists artifacts to look at after every other kind, newest first among themselves', () => {
    const olderCard = SampleNeedsYouItems.artifactToLookAt({
      id: 'aaaaaaaa-0000-4000-8000-000000000031',
      openedAt: '2026-11-27T12:20:00.000Z',
    });
    const newerCard = SampleNeedsYouItems.artifactToLookAt({
      id: 'aaaaaaaa-0000-4000-8000-000000000032',
      openedAt: '2026-11-27T12:30:00.000Z',
    });
    const mention = SampleNeedsYouItems.mention({
      id: 'aaaaaaaa-0000-4000-8000-000000000033',
      openedAt: '2026-11-27T11:00:00.000Z',
    });
    const jira = SampleNeedsYouItems.jiraDue({
      id: 'aaaaaaaa-0000-4000-8000-000000000034',
      openedAt: '2026-11-27T11:00:00.000Z',
      dueDate: '2026-12-01',
    });

    const open = OpenNeedsYouItems.of([
      olderCard,
      jira,
      newerCard,
      mention,
      older,
    ]);

    expect(open.items.map(({ id }) => id)).toEqual([
      older.id,
      mention.id,
      jira.id,
      newerCard.id,
      olderCard.id,
    ]);
  });
});
