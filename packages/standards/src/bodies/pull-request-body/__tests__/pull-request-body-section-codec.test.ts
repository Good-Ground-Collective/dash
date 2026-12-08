import { describe, expect, it } from 'vitest';

import { buildPullRequestBody } from '#src/bodies/pull-request-body/pull-request-body-builder.js';
import { parsePullRequestBody } from '#src/bodies/pull-request-body/pull-request-body-parser.js';
import { renderPullRequestBody } from '#src/bodies/pull-request-body/pull-request-body-renderer.js';

class TicketReading {
  static of(line: string) {
    return parsePullRequestBody(`## Ticket Link\n\n${line}\n`).ticket;
  }
}

describe('the Ticket Link reader with parentheses in the url', () => {
  it('reads balanced and nested balanced parentheses', () => {
    expect(
      TicketReading.of('- [ref-1](https://example.com/wiki/Foo_(bar))'),
    ).toEqual({
      id: 'ref-1',
      url: 'https://example.com/wiki/Foo_(bar)',
    });
    expect(
      TicketReading.of('- [ref-1](https://example.com/a_(b_(c)))'),
    ).toEqual({
      id: 'ref-1',
      url: 'https://example.com/a_(b_(c))',
    });
  });

  it('falls back without throwing on unbalanced input', () => {
    expect(TicketReading.of('- [ref-1](https://example.com/a)b)')).toEqual({
      id: '[ref-1](https://example.com/a)b)',
    });
    expect(TicketReading.of('- [ref-1](https://example.com/a')).toEqual({
      id: '[ref-1](https://example.com/a',
    });
  });

  it('stays linear on a large run of unmatched parentheses', () => {
    const hostile = `[a](${'('.repeat(200_000)}`;

    expect(TicketReading.of(`- ${hostile}`)).toEqual({ id: hostile });
  }, 20_000);

  it('builds, reads back and edits a url with parentheses', () => {
    const built = renderPullRequestBody(
      buildPullRequestBody({
        whatWasChanged: ['One.'],
        whyWasItChanged: 'A reason.',
        ticketId: 'ref-1',
        ticketUrl: 'https://example.com/wiki/Foo_(bar)',
      }),
    );

    const body =
      '## What Was Changed\n\n- One.\n\n## Why Was It Changed\n\nA reason.\n\n## Ticket Link\n\n- [ref-1](https://example.com/wiki/Foo_(bar))';

    expect(built).toBe(body);

    const parsed = parsePullRequestBody(built);

    expect(parsed.ticket).toEqual({
      id: 'ref-1',
      url: 'https://example.com/wiki/Foo_(bar)',
    });

    parsed.ticket = { id: 'ref-2', url: 'https://example.com/wiki/Baz_(qux)' };

    expect(renderPullRequestBody(parsed)).toBe(
      '## What Was Changed\n\n- One.\n\n## Why Was It Changed\n\nA reason.\n\n## Ticket Link\n\n- [ref-2](https://example.com/wiki/Baz_(qux))',
    );
  });
});
