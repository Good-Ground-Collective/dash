import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import { SampleNeedsYouItems } from '#lib/needs-you/__tests__/support/sample-needs-you-items.ts';
import type { NeedsYouAsk } from '#lib/needs-you/needs-you-ask-contracts.ts';
import { QuestionDraftSvelte } from '#lib/questions/answering/draft/question-draft.svelte.ts';
import { QuestionActions } from '#lib/questions/question-actions.ts';
import QuestionCard from '#lib/questions-ui/QuestionCard.svelte';

const now = new Date('2026-12-04T12:00:00.000Z');

class Asking {
  static card(actions: NeedsYouAsk['actions']): string {
    const item = SampleNeedsYouItems.question({
      id: 'aaaaaaaa-0000-4000-8000-000000000001',
      openedAt: '2026-12-04T11:56:00.000Z',
      actions,
    });
    const [ask] = item.asks;
    if (ask === undefined) throw new Error('The sample item asks a question');
    const draft = new QuestionDraftSvelte({ ask });
    return render(QuestionCard, {
      props: { question: { item, ask }, now, draft },
    }).body;
  }
}

describe('QuestionActions', () => {
  it('keeps an https action in order and drops every other address', () => {
    const links = QuestionActions.of({
      actions: [
        { label: 'First', url: 'https://github.com/o/r/pull/1' },
        { label: 'Plain', url: 'http://example.com' },
        { label: 'Script', url: 'javascript:alert(1)' },
        { label: 'File', url: 'file:///etc/passwd' },
        { label: 'Relative', url: '/pull/1' },
        { label: 'Last', url: 'https://example.com/b' },
      ],
    });

    expect(links).toEqual([
      { label: 'First', href: 'https://github.com/o/r/pull/1' },
      { label: 'Last', href: 'https://example.com/b' },
    ]);
  });

  it('returns nothing for an ask without actions', () => {
    expect(QuestionActions.of({})).toEqual([]);
  });
});

describe('QuestionCard actions', () => {
  it('shows each label as a link that opens in a new tab, above the options', () => {
    const html = Asking.card([
      { label: 'Open thread on #1085', url: 'https://github.com/o/r/pull/1' },
      { label: 'Reply on #1086', url: 'https://github.com/o/r/pull/2' },
    ]);

    expect(html.match(/data-part="question-action"/gu)).toHaveLength(2);
    expect(html).toContain('Open thread on #1085');
    expect(html).toContain('href="https://github.com/o/r/pull/2"');
    expect(html.match(/target="_blank"/gu)).toHaveLength(2);
    expect(html.match(/rel="noopener noreferrer"/gu)).toHaveLength(2);
    expect(html.indexOf('question-action')).toBeLessThan(
      html.indexOf('Which layout?'),
    );
  });

  it('shows no action when the ask has none or none is https', () => {
    expect(Asking.card(undefined)).not.toContain('question-action');
    expect(
      Asking.card([{ label: 'Bad', url: 'javascript:alert(1)' }]),
    ).not.toContain('question-action');
  });
});
