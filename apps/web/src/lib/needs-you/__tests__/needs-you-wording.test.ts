import { describe, expect, it } from 'vitest';
import { NeedsYouWording } from '#lib/needs-you/needs-you-wording.ts';
import { SampleNeedsYouItems } from '#lib/needs-you/__tests__/support/sample-needs-you-items.ts';

const asked = SampleNeedsYouItems.open({
  id: 'aaaaaaaa-0000-4000-8000-000000000001',
  openedAt: '2026-11-27T12:00:00.000Z',
});

describe('NeedsYouWording', () => {
  it('labels a question as Question and shows its text', () => {
    expect(NeedsYouWording.pill(asked)).toBe('Question');
    expect(NeedsYouWording.headline(asked)).toBe('Which outbox path?');
  });

  it('shows only the line that asks when a question carries detail', () => {
    const detailed = {
      ...asked,
      question: { text: 'Call it x?\n\n- **Yes** works' },
    };

    expect(NeedsYouWording.headline(detailed)).toBe('Call it x?');
  });

  it('labels a needs-input item with no question as Needs input', () => {
    const silent = { ...asked, question: null };

    expect(NeedsYouWording.pill(silent)).toBe('Needs input');
    expect(NeedsYouWording.headline(silent)).toBe(
      'An agent is waiting for you',
    );
  });

  it('labels a stopped_responding item Stopped responding with its own text', () => {
    const stopped = SampleNeedsYouItems.stopped({
      id: 'aaaaaaaa-0000-4000-8000-000000000003',
      openedAt: '2026-11-27T12:05:00.000Z',
    });

    expect(NeedsYouWording.pill(stopped)).toBe('Stopped responding');
    expect(NeedsYouWording.headline(stopped)).toBe(
      'An agent stopped responding',
    );
  });

  it('reads an orphaned objective by its last known title, or as an objective', () => {
    const titled = SampleNeedsYouItems.orphaned({
      id: 'aaaaaaaa-0000-4000-8000-000000000004',
      openedAt: '2026-11-27T12:10:00.000Z',
    });
    const untitled = SampleNeedsYouItems.orphaned({
      id: 'aaaaaaaa-0000-4000-8000-000000000005',
      openedAt: '2026-11-27T12:10:00.000Z',
      title: null,
    });

    expect(NeedsYouWording.headline(titled)).toBe(
      'No longer in your trackers: Ship the relay',
    );
    expect(NeedsYouWording.headline(untitled)).toBe(
      'No longer in your trackers: an objective',
    );
    expect(NeedsYouWording.where(titled)).toBeNull();
  });
});

describe('NeedsYouWording for a mention and where', () => {
  it('labels a mention by who mentioned the person', () => {
    const mentioned = SampleNeedsYouItems.mention({
      id: 'aaaaaaaa-0000-4000-8000-000000000020',
      openedAt: '2026-12-01T12:10:00.000Z',
      author: 'Grace Example',
    });

    expect(NeedsYouWording.pill(mentioned)).toBe('Mention');
    expect(NeedsYouWording.headline(mentioned)).toBe(
      'Mentioned by Grace Example',
    );
    expect(NeedsYouWording.where(mentioned)).toBeNull();
  });

  it('names the harness and the machine', () => {
    expect(NeedsYouWording.where(asked)).toBe('claude-code on studio-mini');
  });

  it('falls back to the bench, then to the name the hooks report as', () => {
    const where = {
      harness: 'codex',
      machine: null,
      benchId: 'studio',
      reporterName: 'studio-hooks',
      hue: 'blue' as const,
    };

    expect(NeedsYouWording.where({ ...asked, where })).toBe('codex on studio');
    expect(
      NeedsYouWording.where({ ...asked, where: { ...where, benchId: null } }),
    ).toBe('codex on studio-hooks');
  });

  it('says nothing for an item whose session is not known', () => {
    expect(NeedsYouWording.where({ ...asked, where: null })).toBeNull();
  });
});

describe('NeedsYouWording for a major break', () => {
  const broken = SampleNeedsYouItems.majorBreak({
    id: 'aaaaaaaa-0000-4000-8000-000000000010',
    openedAt: '2026-12-01T12:10:00.000Z',
  });

  it('names the workflow and the repository it is failing in', () => {
    expect(NeedsYouWording.pill(broken)).toBe('Major break');
    expect(NeedsYouWording.headline(broken)).toBe(
      'Deploy to staging is failing in acme/lps-api',
    );
  });
});

describe('NeedsYouWording for a due Jira issue', () => {
  const today = new Date(2026, 10, 30, 15, 0);

  function dueOn(dueDate: string) {
    return SampleNeedsYouItems.jiraDue({
      id: 'aaaaaaaa-0000-4000-8000-000000000009',
      openedAt: '2026-11-27T12:10:00.000Z',
      dueDate,
    });
  }

  it('shows a Jira chip and the issue key with its title', () => {
    const item = dueOn('2026-12-02');

    expect(NeedsYouWording.pill(item)).toBe('Jira');
    expect(NeedsYouWording.headline(item)).toBe(
      'DL-10 Draft the synthetic report',
    );
    expect(NeedsYouWording.where(item)).toBeNull();
  });

  it.each([
    ['2026-11-27', 'Overdue'],
    ['2026-11-29', 'Overdue'],
    ['2026-11-30', 'Due today'],
    ['2026-12-02', 'Due Wed'],
    ['2026-12-06', 'Due Sun'],
    ['2026-12-07', 'Due Dec 7'],
  ])('labels an issue due %s as %s on Monday 30 November', (dueDate, label) => {
    expect(NeedsYouWording.due({ item: dueOn(dueDate), now: today })).toBe(
      label,
    );
  });

  it('measures “today” by the viewer’s calendar day, not the time of day', () => {
    const justAfterMidnight = new Date(2026, 10, 30, 0, 5);
    const justBeforeMidnight = new Date(2026, 10, 30, 23, 55);

    expect(
      NeedsYouWording.due({
        item: dueOn('2026-11-30'),
        now: justAfterMidnight,
      }),
    ).toBe('Due today');
    expect(
      NeedsYouWording.due({
        item: dueOn('2026-11-30'),
        now: justBeforeMidnight,
      }),
    ).toBe('Due today');
  });
});

describe('NeedsYouWording for an artifact to look at', () => {
  const card = SampleNeedsYouItems.artifactToLookAt({
    id: 'aaaaaaaa-0000-4000-8000-000000000030',
    openedAt: '2026-12-01T12:10:00.000Z',
    title: 'Dense table',
  });

  it('labels the card To look at and shows the artifact’s title', () => {
    expect(NeedsYouWording.pill(card)).toBe('To look at');
    expect(NeedsYouWording.headline(card)).toBe('Dense table');
  });

  it('names the agent that made the artifact, and no place for it', () => {
    expect(NeedsYouWording.agent(card)).toBe('layout-bot');
    expect(NeedsYouWording.where(card)).toBeNull();
  });
});
