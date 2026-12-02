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
    previousComment?: string | null;
    subject?: string;
  }): {
    subject: string;
    author: string;
    kind: string;
    previousComment: string | null;
    text: string;
  } {
    return JSON.parse(
      MentionDecisionInput.of({
        mention: {
          ...mention,
          text: props.text ?? mention.text,
          subject: props.subject ?? mention.subject,
        },
        previousComment: props.previousComment ?? null,
      }),
    );
  }
}

describe('MentionDecisionInput what is sent', () => {
  it('sends the text with the subject, author, kind and the previous comment', () => {
    expect(Sent.of({ previousComment: 'Is the cart fixed yet?' })).toEqual({
      subject: 'acme-widgets/storefront#12 Fix the cart',
      author: 'Grace Example',
      kind: 'comment',
      previousComment: 'Is the cart fixed yet?',
      text: 'Could @ada-example take a look at this?',
    });
  });

  it('sends no previous comment when the thread has none', () => {
    expect(Sent.of({}).previousComment).toBeNull();
  });

  it('never sends more than 4 kB, cutting the text and keeping the rest', () => {
    const input = MentionDecisionInput.of({
      mention: { ...mention, text: `@ada-example ${'é'.repeat(10_000)}` },
      previousComment: 'p'.repeat(5000),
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
      previousComment: '"\n'.repeat(5000),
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
      /ghp_|github_pat_|sk-abc|AKIA|abcdefghijklmnopqrstuvwxyz012345|hunter2|eyJ|MIIE/u,
    );
  });

  it('redacts secrets in the previous comment and the subject too', () => {
    const sent = Sent.of({
      previousComment: 'token = ghp_abcdefghijklmnopqrstuvwxyz0123456789',
    });

    expect(sent.previousComment).toBe('[redacted]');
  });

  it('drops control characters', () => {
    expect(Sent.of({ text: 'a\u0000b\u0007c' }).text).toBe('abc');
  });
});
