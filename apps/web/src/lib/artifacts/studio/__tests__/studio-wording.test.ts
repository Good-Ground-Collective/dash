import { describe, expect, it } from 'vitest';
import { StudioWording } from '#lib/artifacts/studio/studio-wording.ts';
import { SampleNeedsYouItems } from '#lib/needs-you/__tests__/support/sample-needs-you-items.ts';
import { NeedsYouPanelLink } from '#lib/needs-you/needs-you-panel-link.ts';
import type { OpenQuestion } from '#lib/needs-you/needs-you-item-kinds.ts';

class Samples {
  static questionWith(links: {
    repository?: string;
    ticket?: string;
  }): OpenQuestion {
    const item = SampleNeedsYouItems.question({
      id: 'aaaaaaaa-0000-4000-8000-000000000001',
      openedAt: '2026-12-04T11:56:00.000Z',
      links,
    });
    const [ask] = item.asks;
    if (ask === undefined) throw new Error('The sample asks a question');
    return { item, ask };
  }
}

const { questionWith } = Samples;

describe('StudioWording', () => {
  it('names the Resolve button for the comment it closes', () => {
    expect(StudioWording.resolveLabel(3)).toBe('Resolve comment 3');
  });

  it('writes the byline as agent, repository, ticket and age', () => {
    expect(
      StudioWording.byline({
        question: questionWith({ repository: 'dash', ticket: '#109' }),
        now: new Date('2026-12-04T12:00:00.000Z'),
      }),
    ).toBe('hooks-builder · dash · #109 · asked 4m ago');
  });

  it('leaves out what the agent did not link', () => {
    expect(
      StudioWording.byline({
        question: questionWith({}),
        now: new Date('2026-12-04T12:00:00.000Z'),
      }),
    ).toBe('hooks-builder · asked 4m ago');
  });

  it('writes the version button and the note for an earlier version', () => {
    expect(StudioWording.versionOf({ shown: 3, latest: 3 })).toBe('v3 of 3');
    expect(StudioWording.viewing({ shown: 1, latest: 3 })).toBe(
      'Viewing v1 of 3',
    );
  });

  it('writes the way back to the newest version and the live update', () => {
    expect(StudioWording.backTo(3)).toBe('Back to v3');
    expect(StudioWording.updatedTo(4)).toBe('Updated to v4');
  });

  it('writes what a comment that lost its pin says, and the way to the version that answered it', () => {
    expect(StudioWording.notAttached(4)).toBe('Not attached in v4');
    expect(
      StudioWording.notAttachedDetail({
        made: 2,
        shown: 4,
        subject: 'element',
      }),
    ).toBe('Made on v2. Nothing in v4 matches that element, so it has no pin.');
    expect(StudioWording.see(3)).toBe('See v3');
  });

  it('writes where a comment was made, with the element’s text when it is pinned', () => {
    expect(
      StudioWording.threadMeta({
        on: 'v2',
        where: 'Variant A',
        snippet: 'Tool',
      }),
    ).toBe('v2 · Variant A · “Tool”');
    expect(
      StudioWording.threadMeta({
        on: 'v3',
        where: 'Whole artifact',
        snippet: null,
      }),
    ).toBe('v3 · Whole artifact');
  });
});

describe('StudioWording.isSingle', () => {
  it('is true only for exactly one variant', () => {
    expect(StudioWording.isSingle([])).toBe(false);
    expect(StudioWording.isSingle([{}])).toBe(true);
    expect(StudioWording.isSingle([{}, {}])).toBe(false);
  });
});

describe('StudioWording.frameTitle', () => {
  it('titles a frame with its key among several variants and by label alone when single', () => {
    const variant = { key: 'A', label: 'Dense table' };
    expect(StudioWording.frameTitle(variant, [variant, variant])).toBe(
      'A · Dense table',
    );
    expect(StudioWording.frameTitle(variant, [variant])).toBe('Dense table');
    expect(StudioWording.frameTitle(variant, [])).toBe('A · Dense table');
  });
});

describe('StudioWording.backLabel', () => {
  it('labels the way back Needs you when it leads to Needs you, else Back', () => {
    expect(StudioWording.backLabel(NeedsYouPanelLink.href())).toBe(
      StudioWording.BACK_TO_NEEDS_YOU,
    );
    expect(StudioWording.backLabel('/objectives/x')).toBe(StudioWording.BACK);
  });
});
