import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import { SampleNeedsYouItems } from '#lib/needs-you/__tests__/support/sample-needs-you-items.ts';
import type { NeedsYouAsk } from '#lib/needs-you/needs-you-ask-contracts.ts';
import type { OpenQuestion } from '#lib/needs-you/needs-you-item-kinds.ts';
import { QuestionWording } from '#lib/questions/question-wording.ts';
import { QuestionDraftSvelte } from '#lib/questions/answering/draft/question-draft.svelte.ts';
import QuestionCard from '#lib/questions-ui/QuestionCard.svelte';

const now = new Date('2026-12-04T12:00:00.000Z');

class Asking {
  static open(
    props: {
      links?: NeedsYouAsk['links'];
      questions?: NeedsYouAsk['questions'];
    } = {},
  ): OpenQuestion {
    const item = SampleNeedsYouItems.question({
      id: 'aaaaaaaa-0000-4000-8000-000000000001',
      openedAt: '2026-12-04T11:56:00.000Z',
      ...props,
    });
    const [ask] = item.asks;
    if (ask === undefined) throw new Error('The sample item asks a question');
    return { item, ask };
  }

  static card(questions: NeedsYouAsk['questions']): string {
    const question = Asking.open({
      links: { repository: 'dash', branch: 'feat/109' },
      questions,
    });
    const draft = new QuestionDraftSvelte({ ask: question.ask });
    return render(QuestionCard, { props: { question, now, draft } }).body;
  }
}

const twoQuestions: NeedsYouAsk['questions'] = [
  {
    question: 'Which layout?',
    header: 'Layout',
    multiSelect: false,
    options: [
      { label: 'Table', description: 'Dense', preview: 'a | b' },
      { label: 'Cards' },
    ],
    recommended: 'Table',
  },
  {
    question: 'Which columns?',
    header: 'Columns',
    multiSelect: true,
    options: [{ label: 'Tool' }, { label: 'Branch', preview: 'ignored' }],
  },
];

describe('QuestionWording', () => {
  it.each([
    ['2026-12-04T11:59:40.000Z', 'asked just now'],
    ['2026-12-04T11:56:00.000Z', 'asked 4m ago'],
    ['2026-12-04T09:00:00.000Z', 'asked 3h ago'],
    ['2026-12-02T12:00:00.000Z', 'asked 2d ago'],
  ])('says %s as %s', (openedAt, said) => {
    expect(QuestionWording.asked({ openedAt: new Date(openedAt), now })).toBe(
      said,
    );
  });

  it('puts the harness, the machine and the age in the byline', () => {
    expect(QuestionWording.byline({ question: Asking.open(), now })).toBe(
      'claude-code · studio-mini · asked 4m ago',
    );
  });

  it('makes a chip for each link present, linking only an https address', () => {
    const chips = QuestionWording.chips(
      Asking.open({
        links: {
          repository: 'dash',
          pullRequest: '#412',
          ticket: 'https://example.test/browse/DL-1',
        },
      }),
    );

    expect(chips).toEqual([
      { key: 'repository', label: 'dash', href: null },
      {
        key: 'ticket',
        label: 'https://example.test/browse/DL-1',
        href: 'https://example.test/browse/DL-1',
      },
      { key: 'pullRequest', label: 'PR #412', href: null },
    ]);
  });
});

describe('QuestionWording links', () => {
  it('never links a script address', () => {
    const [chip] = QuestionWording.chips(
      Asking.open({ links: { ticket: 'javascript:alert(1)' } }),
    );

    expect(chip?.href).toBeNull();
  });

  it('previews the recommended option, else the first, and none for several answers', () => {
    const options = [
      { label: 'A', preview: 'first' },
      { label: 'B', preview: 'second' },
    ];
    const base = { question: 'Q', header: 'H', multiSelect: false, options };

    expect(QuestionWording.preview({ ...base, recommended: 'B' })).toBe(
      'second',
    );
    expect(QuestionWording.preview(base)).toBe('first');
    expect(QuestionWording.preview({ ...base, recommended: 'B' }, [0])).toBe(
      'first',
    );
    expect(QuestionWording.preview({ ...base, multiSelect: true })).toBeNull();
    expect(
      QuestionWording.preview({ ...base, options: [{ label: 'A' }] }),
    ).toBeNull();
  });
});

describe('QuestionWording byline', () => {
  it('shows the age of its own question, not of the item that carries it', () => {
    const item = SampleNeedsYouItems.question({
      id: 'aaaaaaaa-0000-4000-8000-000000000001',
      openedAt: '2026-12-04T09:00:00.000Z',
      askedAt: '2026-12-04T11:59:40.000Z',
    });
    const [ask] = item.asks;
    if (ask === undefined) throw new Error('The sample item asks a question');

    expect(QuestionWording.byline({ question: { item, ask }, now })).toBe(
      'claude-code · studio-mini · asked just now',
    );
  });
});

describe('QuestionWording yes and no', () => {
  const base = { question: 'Q', header: 'H', multiSelect: false };

  it.each([
    [['Yes', 'No'], true],
    [['no', ' YES '], true],
    [['Yes', 'No', 'Maybe'], false],
    [['Yes', 'Later'], false],
  ])('reads %j as a quick row: %s', (labels, quick) => {
    const options = labels.map((label) => ({ label }));

    expect(QuestionWording.isYesNo({ ...base, options })).toBe(quick);
  });

  it('never makes a quick row of a question that takes several answers', () => {
    expect(
      QuestionWording.isYesNo({
        ...base,
        multiSelect: true,
        options: [{ label: 'Yes' }, { label: 'No' }],
      }),
    ).toBe(false);
  });
});

describe('QuestionWording previews', () => {
  it('never shows a preview that belongs to an option other than the recommended or first', () => {
    const base = {
      question: 'Q',
      header: 'H',
      multiSelect: false,
      options: [
        { label: 'A' },
        { label: 'B' },
        { label: 'C', preview: 'third' },
      ],
    };

    expect(QuestionWording.preview({ ...base, recommended: 'B' })).toBeNull();
    expect(QuestionWording.preview(base)).toBeNull();
    expect(
      QuestionWording.previewOption({ ...base, recommended: 'B' }),
    ).toBeNull();
  });

  it('names the option whose preview it shows', () => {
    const base = {
      question: 'Q',
      header: 'H',
      multiSelect: false,
      options: [
        { label: 'A', preview: 'first' },
        { label: 'B', preview: 'second' },
      ],
    };

    expect(QuestionWording.previewOption({ ...base, recommended: 'B' })).toBe(
      'B',
    );
    expect(QuestionWording.previewOption(base)).toBe('A');
  });
});

describe('QuestionCard', () => {
  it('shows who asked, the chips and the context above every question', () => {
    const html = Asking.card(twoQuestions);

    expect(html).toContain('hooks-builder');
    expect(html).toContain('claude-code · studio-mini · asked 4m ago');
    expect(html).toContain('feat/109');
    expect(html).toContain('Two calls before I build the list.');
    expect(html).toContain('Which layout?');
    expect(html).toContain('Which columns?');
  });

  it('numbers the options, badges the recommended one and says Pick any', () => {
    const html = Asking.card(twoQuestions);

    expect(html.match(/<span class="key[^"]*">\d<\/span>/gu)).toHaveLength(4);
    expect(html.match(/Recommended/gu)).toHaveLength(1);
    expect(html.match(/Pick any/gu)).toHaveLength(1);
    expect(html.match(/Something else…/gu)).toHaveLength(2);
  });

  it('previews only a single-choice question, showing the recommended option', () => {
    const html = Asking.card(twoQuestions);

    expect(html.match(/<pre/gu)).toHaveLength(1);
    expect(html).toContain('a | b');
    expect(html).not.toContain('ignored');
  });

  it('draws nothing for an attachment nobody gave', () => {
    expect(Asking.card(twoQuestions)).not.toContain('question-attachment');
  });
});
