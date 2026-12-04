import { describe, expect, it } from 'vitest';

import { ticketLinkRuleDraftSchema } from '#src/github-feed/contracts/ticket-link-rule/ticket-link-rule.ts';

const jiraTemplate = 'https://example.atlassian.net/browse/ABC-<num>';

describe('ticketLinkRuleDraftSchema', () => {
  it('trims a prefix and a template that are valid', () => {
    expect(
      ticketLinkRuleDraftSchema.parse({
        prefix: ' ABC- ',
        urlTemplate: ` ${jiraTemplate} `,
      }),
    ).toEqual({ prefix: 'ABC-', urlTemplate: jiraTemplate });
  });

  it('accepts a template with <num> in the query', () => {
    expect(
      ticketLinkRuleDraftSchema.safeParse({
        prefix: 'LIN_',
        urlTemplate: 'https://linear.example.com/issue?id=<num>',
      }).success,
    ).toBe(true);
  });

  it.each([
    ['has no <num>', 'https://example.atlassian.net/browse/ABC-1'],
    ['has <num> twice', 'https://example.com/<num>/<num>'],
    ['is not https', 'http://example.atlassian.net/browse/ABC-<num>'],
    ['has no scheme', 'example.atlassian.net/browse/ABC-<num>'],
    ['has no host', 'https://<num>'],
    ['is empty', ' '],
  ])('refuses a template that %s', (_name, urlTemplate) => {
    expect(
      ticketLinkRuleDraftSchema.safeParse({ prefix: 'ABC-', urlTemplate })
        .success,
    ).toBe(false);
  });

  it.each([
    ['has a space', 'AB C-'],
    ['has a slash', 'ABC/'],
    ['is empty', ''],
    ['is over 40 characters', 'A'.repeat(41)],
  ])('refuses a prefix that %s', (_name, prefix) => {
    expect(
      ticketLinkRuleDraftSchema.safeParse({
        prefix,
        urlTemplate: jiraTemplate,
      }).success,
    ).toBe(false);
  });
});
