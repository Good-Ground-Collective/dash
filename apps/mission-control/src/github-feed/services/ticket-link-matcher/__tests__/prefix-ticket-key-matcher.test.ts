import { describe, expect, it } from 'vitest';

import type { TicketLinkRule } from '#src/github-feed/contracts/ticket-link-rule/ticket-link-rule.ts';
import { PrefixTicketKeyMatcher } from '#src/github-feed/services/ticket-link-matcher/prefix-ticket-key-matcher.ts';

class Rules {
  static abc(): TicketLinkRule {
    return {
      id: '6f1c3a52-0b0e-4a53-9d0a-1c1f3a0a0001',
      prefix: 'ABC-',
      urlTemplate: 'https://example.atlassian.net/browse/ABC-<num>',
    };
  }

  static ops(): TicketLinkRule {
    return {
      id: '6f1c3a52-0b0e-4a53-9d0a-1c1f3a0a0002',
      prefix: 'OPS-',
      urlTemplate: 'https://tickets.example.com/ops/<num>',
    };
  }
}

class Matching {
  static keys(props: {
    title?: string;
    description?: string;
    rules?: TicketLinkRule[];
  }): string[] {
    return new PrefixTicketKeyMatcher()
      .match({
        title: props.title ?? '',
        description: props.description ?? '',
        rules: props.rules ?? [Rules.abc(), Rules.ops()],
      })
      .map((link) => link.key);
  }
}

describe('PrefixTicketKeyMatcher links', () => {
  it('builds the link from the rule template and labels it with the key and host', () => {
    const links = new PrefixTicketKeyMatcher().match({
      title: 'Fix the badge ABC-8',
      description: '',
      rules: [Rules.abc()],
    });

    expect(links).toEqual([
      {
        key: 'ABC-8',
        url: 'https://example.atlassian.net/browse/ABC-8',
        host: 'example.atlassian.net',
      },
    ]);
  });

  it('links each key through the rule whose prefix it has', () => {
    const links = new PrefixTicketKeyMatcher().match({
      title: 'ABC-1 and OPS-2',
      description: '',
      rules: [Rules.abc(), Rules.ops()],
    });

    expect(links.map((link) => [link.key, link.url, link.host])).toEqual([
      [
        'ABC-1',
        'https://example.atlassian.net/browse/ABC-1',
        'example.atlassian.net',
      ],
      ['OPS-2', 'https://tickets.example.com/ops/2', 'tickets.example.com'],
    ]);
  });

  it('keeps every digit of a long ticket number', () => {
    const links = new PrefixTicketKeyMatcher().match({
      title: 'QA-20481 follow-up',
      description: '',
      rules: [
        {
          ...Rules.ops(),
          prefix: 'QA-',
          urlTemplate: 'https://qa.example.com/t/<num>',
        },
      ],
    });

    expect(links.map((link) => link.url)).toEqual([
      'https://qa.example.com/t/20481',
    ]);
  });

  it('answers nothing without rules', () => {
    expect(Matching.keys({ title: 'ABC-1', rules: [] })).toEqual([]);
  });

  it('skips a rule whose template is not a web address', () => {
    const broken = { ...Rules.abc(), urlTemplate: 'not a url <num>' };

    expect(Matching.keys({ title: 'ABC-1', rules: [broken] })).toEqual([]);
  });
});

describe('PrefixTicketKeyMatcher web addresses', () => {
  it.each(['javascript:alert(<num>)', 'http://tickets.example.com/<num>'])(
    'skips a rule whose template is not https (%s) and still matches an https rule',
    (urlTemplate) => {
      const insecure = { ...Rules.abc(), urlTemplate };

      expect(
        Matching.keys({
          title: 'ABC-1 and OPS-2',
          rules: [insecure, Rules.ops()],
        }),
      ).toEqual(['OPS-2']);
    },
  );
});

describe('PrefixTicketKeyMatcher where it looks', () => {
  it('finds a key in a conventional commit scope', () => {
    expect(Matching.keys({ title: 'feat(ABC-8): show tickets' })).toEqual([
      'ABC-8',
    ]);
  });

  it('finds a key in the description', () => {
    expect(
      Matching.keys({ description: 'Part of OPS-7.\n\nSee also ABC-9' }),
    ).toEqual(['OPS-7', 'ABC-9']);
  });

  it('lists title matches before description matches', () => {
    expect(
      Matching.keys({ title: 'OPS-3 cleanup', description: 'Follows ABC-1' }),
    ).toEqual(['OPS-3', 'ABC-1']);
  });
});

describe('PrefixTicketKeyMatcher code in the description', () => {
  it('ignores keys inside fenced code', () => {
    const description = [
      'Before ABC-1',
      '```ts',
      'const key = "ABC-2";',
      '```',
      '~~~',
      'ABC-3',
      '~~~',
      'After ABC-4',
    ].join('\n');

    expect(Matching.keys({ description })).toEqual(['ABC-1', 'ABC-4']);
  });

  it('ignores keys in a fence that is never closed', () => {
    expect(Matching.keys({ description: 'ABC-1\n```\nABC-2\nABC-3' })).toEqual([
      'ABC-1',
    ]);
  });

  it('ignores keys inside inline code', () => {
    expect(
      Matching.keys({ description: 'Run `ABC-1` and ``ABC-2`` then ABC-3' }),
    ).toEqual(['ABC-3']);
  });

  it('closes an empty fenced block', () => {
    expect(
      Matching.keys({ description: 'Logs\n```\n```\nCloses ABC-1' }),
    ).toEqual(['ABC-1']);
  });

  it('does not open a backtick fence whose info string has backticks', () => {
    expect(
      Matching.keys({ description: '```npm test``` first\nCloses ABC-2' }),
    ).toEqual(['ABC-2']);
  });

  it('lets a tilde fence info string hold backticks', () => {
    expect(
      Matching.keys({ description: '~~~ `x`\nABC-1\n~~~\nABC-2' }),
    ).toEqual(['ABC-2']);
  });

  it('does not let inline code cross a blank line', () => {
    expect(
      Matching.keys({
        description: 'Press the ` key\n\nCloses ABC-3, see `x`',
      }),
    ).toEqual(['ABC-3']);
  });

  it('reads a description written with Windows line endings', () => {
    expect(
      Matching.keys({ description: 'ABC-1\r\n```\r\nABC-2\r\n```\r\nABC-3' }),
    ).toEqual(['ABC-1', 'ABC-3']);
  });
});

describe('PrefixTicketKeyMatcher what counts as a key', () => {
  it('matches without regard to letter case and keeps the case as written', () => {
    expect(Matching.keys({ title: 'fix abc-7 and Ops-5' })).toEqual([
      'abc-7',
      'Ops-5',
    ]);
  });

  it('does not match a key that continues a longer word', () => {
    expect(Matching.keys({ title: 'XABC-7 ABC-7x ABC-7_a ABC-' })).toEqual([]);
  });

  it('matches a key beside punctuation', () => {
    expect(
      Matching.keys({ title: 'branch/feature-ABC-7, (OPS-4). [ABC-5]' }),
    ).toEqual(['ABC-7', 'OPS-4', 'ABC-5']);
  });

  it('lets the longest overlapping prefix win', () => {
    const short = Rules.abc();
    const long = {
      ...Rules.ops(),
      prefix: 'ABC-WEB-',
      urlTemplate: 'https://web.example.com/<num>',
    };

    const links = new PrefixTicketKeyMatcher().match({
      title: 'ABC-WEB-5 ABC-6',
      description: '',
      rules: [short, long],
    });

    expect(links.map((link) => [link.key, link.host])).toEqual([
      ['ABC-WEB-5', 'web.example.com'],
      ['ABC-6', 'example.atlassian.net'],
    ]);
  });
});

describe('PrefixTicketKeyMatcher limits', () => {
  it('lists a ticket once however often or in whatever case it appears', () => {
    expect(
      Matching.keys({
        title: 'ABC-1 abc-1',
        description: 'ABC-1 again, and OPS-2, ops-2',
      }),
    ).toEqual(['ABC-1', 'OPS-2']);
  });

  it('keeps at most five, title matches first', () => {
    expect(
      Matching.keys({
        title: 'ABC-1 ABC-2 ABC-3',
        description: 'ABC-4 ABC-5 ABC-6 ABC-7',
      }),
    ).toEqual(['ABC-1', 'ABC-2', 'ABC-3', 'ABC-4', 'ABC-5']);
  });
});
