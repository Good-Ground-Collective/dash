import { describe, expect, it } from 'vitest';
import { TicketLinkEntries } from '#lib/ticket-links/ticket-link-entries.ts';

const jira = 'https://example.atlassian.net/browse/ABC-<num>';
const existing = [{ id: 'rule-1', prefix: 'ABC-', urlTemplate: jira }];

describe('TicketLinkEntries.problems', () => {
  it('finds none in a prefix and a template that Mission Control accepts', () => {
    expect(
      TicketLinkEntries.problems({
        draft: {
          prefix: 'LIN-',
          urlTemplate: 'https://linear.example.com/<num>',
        },
        existing,
      }),
    ).toEqual({ prefix: null, urlTemplate: null });
  });

  it.each([
    [
      'a template with no <num>',
      'https://example.com/ABC-1',
      '<num> exactly once',
    ],
    [
      'a template with <num> twice',
      'https://example.com/<num>/<num>',
      '<num> exactly once',
    ],
    [
      'a template that is not https',
      'http://example.com/<num>',
      'start with https://',
    ],
    ['a blank template', '  ', 'Enter the address'],
    ['a template with no host', 'https://<num>', 'after the host'],
  ])('refuses %s', (_name, urlTemplate, message) => {
    const problems = TicketLinkEntries.problems({
      draft: { prefix: 'LIN-', urlTemplate },
      existing,
    });

    expect(problems.urlTemplate).toContain(message);
    expect(problems.prefix).toBeNull();
  });

  it.each([
    ['a blank prefix', ' ', 'Enter the prefix'],
    ['a prefix with a space', 'AB C-', 'letters, digits'],
    ['a prefix the connection has', ' ABC- ', 'already has a ticket link'],
    [
      'a prefix the connection has in another letter case',
      'abc-',
      'already has a ticket link',
    ],
  ])('refuses %s', (_name, prefix, message) => {
    const problems = TicketLinkEntries.problems({
      draft: { prefix, urlTemplate: jira },
      existing,
    });

    expect(problems.prefix).toContain(message);
  });
});

describe('TicketLinkEntries.preview', () => {
  it('shows the key a ticket would have and the address it opens', () => {
    expect(
      TicketLinkEntries.preview({
        prefix: ' ENG_ ',
        urlTemplate: 'https://example.atlassian.net/browse/ENG_<num>',
      }),
    ).toBe('ENG_1234 → https://example.atlassian.net/browse/ENG_1234');
  });

  it('shows nothing while either field has a problem', () => {
    expect(
      TicketLinkEntries.preview({
        prefix: 'ABC-',
        urlTemplate: 'https://x.example',
      }),
    ).toBeNull();
    expect(
      TicketLinkEntries.preview({ prefix: '', urlTemplate: jira }),
    ).toBeNull();
  });
});

describe('TicketLinkEntries.failure', () => {
  it('asks the person to sign in again on a 401', () => {
    const message = TicketLinkEntries.failure({ status: 401, code: null });

    expect(message).toContain('Sign in again');
    expect(message).not.toContain('could not be saved');
  });

  it('says only an owner can change the list on a 403', () => {
    expect(TicketLinkEntries.failure({ status: 403, code: null })).toBe(
      'Only a workspace owner can change ticket links.',
    );
  });

  it.each([
    ['500', 500],
    ['no answer', null],
  ])('words the fallback for a load or a save on %s', (_name, status) => {
    expect(TicketLinkEntries.failure({ status, code: null })).toBe(
      'Ticket links could not be loaded or saved. Try again in a moment.',
    );
  });

  it('names a prefix that is taken, whatever the status', () => {
    expect(
      TicketLinkEntries.failure({
        status: 409,
        code: 'TICKET_LINK_PREFIX_TAKEN',
      }),
    ).toContain('already has a ticket link');
  });
});
