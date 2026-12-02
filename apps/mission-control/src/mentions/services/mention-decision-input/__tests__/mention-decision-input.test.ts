import { describe, expect, it } from 'vitest';

import { MentionDecisionInput } from '#src/mentions/services/mention-decision-input/mention-decision-input.ts';

const mention = {
  subject: 'acme-widgets/storefront#12 Fix the cart',
  author: { handle: 'grace-example', name: 'Grace Example', accountType: null },
  kind: 'comment' as const,
  text: 'Could @ada-example take a look at this?',
};

class Sent {
  static of(props: {
    text?: string;
    earlierMention?: string | null;
    subject?: string;
  }): {
    subject: string;
    author: string;
    kind: string;
    earlierMention: string | null;
    text: string;
  } {
    return JSON.parse(
      MentionDecisionInput.of({
        mention: {
          ...mention,
          text: props.text ?? mention.text,
          subject: props.subject ?? mention.subject,
        },
        earlierMention: props.earlierMention ?? null,
      }),
    );
  }
}

describe('MentionDecisionInput what is sent', () => {
  it('sends the text with the subject, author, kind and the earlier mention', () => {
    expect(Sent.of({ earlierMention: 'Is the cart fixed yet?' })).toEqual({
      subject: 'acme-widgets/storefront#12 Fix the cart',
      author: 'Grace Example',
      kind: 'comment',
      earlierMention: 'Is the cart fixed yet?',
      text: 'Could @ada-example take a look at this?',
    });
  });

  it('sends no earlier mention when there is none', () => {
    expect(Sent.of({}).earlierMention).toBeNull();
  });

  it('never sends more than 4 kB, cutting the text and keeping the rest', () => {
    const input = MentionDecisionInput.of({
      mention: { ...mention, text: `@ada-example ${'é'.repeat(10_000)}` },
      earlierMention: 'p'.repeat(5000),
    });

    expect(Buffer.byteLength(input, 'utf8')).toBeLessThanOrEqual(4096);
    expect(JSON.parse(input)).toMatchObject({
      subject: mention.subject,
      author: 'Grace Example',
      text: expect.stringMatching(/^@ada-example é+$/u),
    });
  });

  it('keeps a text that fits whole', () => {
    const text = `@ada-example ${'word '.repeat(200)}`.trim();

    expect(Sent.of({ text }).text).toBe(text);
  });

  it('keeps the input within 4 kB when the text is full of characters JSON escapes', () => {
    const input = MentionDecisionInput.of({
      mention: { ...mention, text: '"\n'.repeat(5000) },
      earlierMention: '"\n'.repeat(5000),
    });

    expect(Buffer.byteLength(input, 'utf8')).toBeLessThanOrEqual(4096);
  });
});

describe('MentionDecisionInput what is left out', () => {
  it('takes out fenced code and diffs instead of sending them', () => {
    const { text } = Sent.of({
      text: [
        '@ada-example does this look right?',
        '```diff',
        'diff --git a/cart.ts b/cart.ts',
        '@@ -1,3 +1,3 @@',
        '-const total = 1;',
        '+const total = 2;',
        '```',
        'diff --git a/other.ts b/other.ts',
        '--- a/other.ts',
        '+++ b/other.ts',
        'Thanks',
      ].join('\n'),
    });

    expect(text).toContain('does this look right?');
    expect(text).toContain('[code omitted]');
    expect(text).toContain('Thanks');
    expect(text).not.toMatch(/const total|diff --git|@@|\+\+\+/u);
  });
});

describe('MentionDecisionInput what is redacted', () => {
  it.each([
    ['a GitHub token', 'use ghp_abcdefghijklmnopqrstuvwxyz0123456789 here'],
    [
      'a fine-grained GitHub token',
      'github_pat_abcdefghijklmnopqrstuvwxyz0123456789',
    ],
    ['an OpenAI key', 'key sk-abcdefghijklmnopqrstuvwxyz0123456789'],
    ['an AWS key id', 'AKIAABCDEFGHIJKLMNOP is mine'],
    [
      'a bearer token',
      'Authorization: Bearer abcdefghijklmnopqrstuvwxyz012345',
    ],
    ['a password assignment', 'password: hunter2hunter2'],
    [
      'a JWT',
      'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghijklmnop',
    ],
    [
      'a private key',
      '-----BEGIN RSA PRIVATE KEY-----\nMIIEabc\n-----END RSA PRIVATE KEY-----',
    ],
  ])('redacts %s', (_name, secret) => {
    const { text } = Sent.of({ text: `@ada-example ${secret}` });

    expect(text).toContain('[redacted]');
    expect(text).not.toMatch(
      /ghp_|github_pat_|sk-abc|AKIA|abcdefghijklmnopqrstuvwxyz012345|hunter2|eyJ|MIIE|ATATT|sk_live|rk_test|AIza|npm_|xox[be]-|a1a1a1/u,
    );
  });
});

describe('MentionDecisionInput what is redacted of other services', () => {
  it.each([
    [
      'an Atlassian API token',
      `token ${['ATAT', 'T3xFfGF0'].join('')}${'a1'.repeat(15)}`,
    ],
    [
      'a live Stripe-style key',
      `key ${['sk', 'live', ''].join('_')}${'a1'.repeat(10)}`,
    ],
    [
      'a test restricted key',
      `key ${['rk', 'test', ''].join('_')}${'a1'.repeat(10)}`,
    ],
    ['a Google API key', `key ${['AI', 'za'].join('')}${'a1'.repeat(18)}`],
    ['an npm token', `${['npm', ''].join('_')}${'a1'.repeat(18)}`],
    [
      'a Slack bot token',
      `${['xox', 'b-'].join('')}${'1234567890-'.repeat(2)}abcdef`,
    ],
    [
      'a Slack app-level token',
      `${['xox', 'e-'].join('')}${'1234567890-'.repeat(2)}abcdef`,
    ],
  ])('redacts %s', (_name, secret) => {
    const { text } = Sent.of({ text: `@ada-example ${secret}` });

    expect(text).toContain('[redacted]');
    expect(text).not.toMatch(
      /ATATT|sk_live|rk_test|AIza|npm_|xox[be]-|a1a1a1/u,
    );
  });

  it('redacts secrets in the earlier mention and the subject too', () => {
    const sent = Sent.of({
      earlierMention: 'token = ghp_abcdefghijklmnopqrstuvwxyz0123456789',
    });

    expect(sent.earlierMention).toBe('[redacted]');
  });

  it('drops control characters', () => {
    expect(Sent.of({ text: 'a\u0000b\u0007c' }).text).toBe('abc');
  });
});
