import { describe, expect, it } from 'vitest';

import {
  type AdfNode,
  JiraRichText,
} from '#src/contracts/jira-rich-text/jira-rich-text.ts';

class Adf {
  static paragraph(...content: AdfNode[]): AdfNode {
    return { type: 'paragraph', content };
  }

  static text(value: string): AdfNode {
    return { type: 'text', text: value };
  }

  static mention(id: string, name: string): AdfNode {
    return { type: 'mention', attrs: { id, text: `@${name}` } };
  }
}

describe('JiraRichText.read of a document', () => {
  it('lists the accounts its mention nodes name and shows their names in the text', () => {
    const read = JiraRichText.readDocument({
      type: 'doc',
      content: [
        Adf.paragraph(
          Adf.text('Can '),
          Adf.mention('acct-ada', 'Ada Example'),
          Adf.text(' look?'),
        ),
      ],
    });

    expect(read).toEqual({
      text: 'Can @Ada Example look?',
      mentions: [{ handle: 'acct-ada', quoted: false }],
    });
  });

  it('marks what a block quote holds as quoted, line by line', () => {
    const read = JiraRichText.readDocument({
      type: 'doc',
      content: [
        {
          type: 'blockquote',
          content: [
            Adf.paragraph(
              Adf.mention('acct-ada', 'Ada Example'),
              Adf.text(' said so'),
            ),
          ],
        },
        Adf.paragraph(Adf.text('Agreed.')),
      ],
    });

    expect(read).toEqual({
      text: '> @Ada Example said so\nAgreed.',
      mentions: [{ handle: 'acct-ada', quoted: true }],
    });
  });
});

describe('JiraRichText.readDocument text', () => {
  it('finds an `[~accountid:…]` written in a text node', () => {
    const read = JiraRichText.readDocument({
      type: 'doc',
      content: [Adf.paragraph(Adf.text('ping [~accountid:acct-ada] please'))],
    });

    expect(read.mentions).toEqual([{ handle: 'acct-ada', quoted: false }]);
  });

  it('keeps a hard break as a line break and reads text inside lists', () => {
    const read = JiraRichText.readDocument({
      type: 'doc',
      content: [
        Adf.paragraph(Adf.text('one'), { type: 'hardBreak' }, Adf.text('two')),
        {
          type: 'bulletList',
          content: [
            { type: 'listItem', content: [Adf.paragraph(Adf.text('three'))] },
          ],
        },
      ],
    });

    expect(read.text).toBe('one\ntwo\nthree');
  });
});

describe('JiraRichText.read of wiki markup', () => {
  it('finds an `[~accountid:…]` mention', () => {
    expect(
      JiraRichText.readMarkup('Hi [~accountid:acct-ada], see this'),
    ).toEqual({
      text: 'Hi [~accountid:acct-ada], see this',
      mentions: [{ handle: 'acct-ada', quoted: false }],
    });
  });

  it('marks a `bq.` paragraph and a `{quote}` block as quoted', () => {
    const read = JiraRichText.readMarkup(
      [
        'bq. [~accountid:acct-ada] wrote this',
        'fresh line',
        '{quote}',
        '[~accountid:acct-ada] again',
        '{quote}',
        'ping [~accountid:acct-ada]',
      ].join('\n'),
    );

    expect(read.mentions).toEqual([
      { handle: 'acct-ada', quoted: true },
      { handle: 'acct-ada', quoted: true },
      { handle: 'acct-ada', quoted: false },
    ]);
    expect(read.text.split('\n')[0]).toBe('> [~accountid:acct-ada] wrote this');
  });
});
