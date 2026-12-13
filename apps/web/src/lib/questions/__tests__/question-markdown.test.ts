import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import { QuestionMarkdown } from '#lib/questions/question-markdown.ts';
import QuestionText from '#lib/questions-ui/QuestionText.svelte';

describe('QuestionMarkdown', () => {
  it('leads with a short first paragraph and leaves the rest as body', () => {
    const { lead, body } = QuestionMarkdown.read(
      'Start the mission?\n\nThis covers:\n- building\n- merging',
    );

    expect(lead).toEqual([{ kind: 'text', text: 'Start the mission?' }]);
    expect(body.map(({ kind }) => kind)).toEqual(['paragraph', 'list']);
  });

  it('ends the lead at a single line break', () => {
    const { lead, body } = QuestionMarkdown.read(
      'Start it?\nIt covers **all**.',
    );

    expect(lead).toEqual([{ kind: 'text', text: 'Start it?' }]);
    expect(body).toEqual([
      {
        kind: 'paragraph',
        children: [
          { kind: 'text', text: 'It covers ' },
          { kind: 'strong', children: [{ kind: 'text', text: 'all' }] },
          { kind: 'text', text: '.' },
        ],
      },
    ]);
  });

  it('has no lead when the first line is over 200 characters', () => {
    expect(QuestionMarkdown.read('a'.repeat(200)).lead).not.toBeNull();
    expect(QuestionMarkdown.read('a'.repeat(201))).toMatchObject({
      lead: null,
      body: [{ kind: 'paragraph' }],
    });
  });

  it('has no lead when the question opens with a list', () => {
    expect(QuestionMarkdown.read('- a\n- b').lead).toBeNull();
  });

  it('sums a question up on one line without markup', () => {
    expect(QuestionMarkdown.summary('Start **it**, `now`?\n\n- more')).toBe(
      'Start it, now?',
    );
    expect(QuestionMarkdown.summary('- a\n- **b**')).toBe('a b');
  });

  it('reads a blank question as nothing', () => {
    expect(QuestionMarkdown.read(' ')).toEqual({ lead: null, body: [] });
  });
});

describe('QuestionMarkdown', () => {
  it('keeps markup an agent wrote literal and strikes a closed question', () => {
    const { body } = render(QuestionText, {
      props: { source: '<b>Go?</b>\n\n- <i>x</i>', struck: true },
    });

    expect(body).toContain('&lt;b>Go?&lt;/b>');
    expect(body).not.toMatch(/<[bi]>/u);
    expect(body).toContain('data-struck="true"');
  });
});

describe('QuestionMarkdown headings and summaries', () => {
  it('takes a short opening heading as the lead and the summary', () => {
    const source = '## Deploy now?\n\nIt ships all.';

    expect(QuestionMarkdown.read(source)).toEqual({
      lead: [{ kind: 'text', text: 'Deploy now?' }],
      body: [
        {
          kind: 'paragraph',
          children: [{ kind: 'text', text: 'It ships all.' }],
        },
      ],
    });
    expect(QuestionMarkdown.summary(source)).toBe('Deploy now?');
  });

  it('sums up task lists, code blocks and headings on one line when there is no lead', () => {
    expect(
      QuestionMarkdown.summary('- [ ] one\n- [x] two\n\n```\na\nb\n```'),
    ).toBe('one two a b');
    expect(
      QuestionMarkdown.summary(`${'long '.repeat(50)}\n\n## Then this`),
    ).toContain(' Then this');
  });
});
