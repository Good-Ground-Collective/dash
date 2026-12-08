import { describe, expect, it } from 'vitest';

import { pullRequestBody } from '#src/bodies/pull-request-body.js';
import { buildPullRequestBody } from '#src/bodies/pull-request-body/pull-request-body-builder.js';
import { parsePullRequestBody } from '#src/bodies/pull-request-body/pull-request-body-parser.js';
import { renderPullRequestBody } from '#src/bodies/pull-request-body/pull-request-body-renderer.js';
import { validatePullRequestBody } from '#src/bodies/pull-request-body/pull-request-body-validator.js';

/** Renders fields to markdown. The expected strings in this file are the bodies flight-rules' `DefaultPullRequestBuilder.build` returns for the same fields, copied from its tests with the tracker names made neutral. */
class FieldsRendering {
  static of(fields: Parameters<typeof buildPullRequestBody>[0]): string {
    return renderPullRequestBody(buildPullRequestBody(fields));
  }
}

describe('buildPullRequestBody matches flight-rules DefaultPullRequestBuilder.build', () => {
  it('renders every section for a fully populated template', () => {
    expect(
      FieldsRendering.of({
        whatWasChanged: [
          'Added a Zod schema for PR bodies.',
          'Added a deterministic renderer.',
        ],
        whyWasItChanged:
          'Agentic PR bodies read as slop. This gives every PR the same human-facing shape.',
        otsMaterials: '```json\n{ "ok": true }\n```',
        ticketId: 'ref-30',
        ticketUrl: 'https://tracker.example.com/browse/ref-30',
      }),
    ).toBe(
      [
        '## What Was Changed',
        '',
        '- Added a Zod schema for PR bodies.',
        '- Added a deterministic renderer.',
        '',
        '## Why Was It Changed',
        '',
        'Agentic PR bodies read as slop. This gives every PR the same human-facing shape.',
        '',
        '## OTS Materials',
        '',
        '<details><summary>Click to expand</summary>',
        '',
        '```json\n{ "ok": true }\n```',
        '',
        '</details>',
        '',
        '## Ticket Link',
        '',
        '- [ref-30](https://tracker.example.com/browse/ref-30)',
      ].join('\n'),
    );
  });
});

describe('buildPullRequestBody with optional sections left out', () => {
  it('omits OTS Materials and Ticket Link when their fields are absent', () => {
    expect(
      FieldsRendering.of({
        whatWasChanged: ['Fixed the thing.'],
        whyWasItChanged: 'It was broken.',
      }),
    ).toBe(
      [
        '## What Was Changed',
        '',
        '- Fixed the thing.',
        '',
        '## Why Was It Changed',
        '',
        'It was broken.',
      ].join('\n'),
    );
  });

  it('renders a bare ticket id when no url is supplied', () => {
    expect(
      FieldsRendering.of({
        whatWasChanged: ['Fixed the thing.'],
        whyWasItChanged: 'It was broken.',
        ticketId: 'ref-30',
      }),
    ).toBe(
      '## What Was Changed\n\n- Fixed the thing.\n\n## Why Was It Changed\n\nIt was broken.\n\n## Ticket Link\n\n- ref-30',
    );
  });

  it('renders a ticket url containing balanced parentheses unescaped', () => {
    expect(
      FieldsRendering.of({
        whatWasChanged: ['Fixed the thing.'],
        whyWasItChanged: 'It was broken.',
        ticketId: 'ref-1',
        ticketUrl: 'https://example.com/wiki/Foo_(bar)',
      }),
    ).toBe(
      '## What Was Changed\n\n- Fixed the thing.\n\n## Why Was It Changed\n\nIt was broken.\n\n## Ticket Link\n\n- [ref-1](https://example.com/wiki/Foo_(bar))',
    );
  });

  it('renders a bare url when no id is supplied', () => {
    expect(
      FieldsRendering.of({
        whatWasChanged: ['Fixed the thing.'],
        whyWasItChanged: 'It was broken.',
        ticketUrl: 'https://tracker.example.com/browse/ref-30',
      }),
    ).toBe(
      '## What Was Changed\n\n- Fixed the thing.\n\n## Why Was It Changed\n\nIt was broken.\n\n## Ticket Link\n\n- https://tracker.example.com/browse/ref-30',
    );
  });
});

describe('buildPullRequestBody with OTS Materials', () => {
  it('renders OTS Materials without a ticket, with the details wrapper closed', () => {
    expect(
      FieldsRendering.of({
        whatWasChanged: ['One.', 'Two.', 'Three.', 'Four.', 'Five.'],
        whyWasItChanged: 'A reason.\n\nA second paragraph.',
        otsMaterials: '![shot](https://example.com/shot.png)',
      }),
    ).toBe(
      '## What Was Changed\n\n- One.\n- Two.\n- Three.\n- Four.\n- Five.\n\n## Why Was It Changed\n\nA reason.\n\nA second paragraph.\n\n## OTS Materials\n\n<details><summary>Click to expand</summary>\n\n![shot](https://example.com/shot.png)\n\n</details>',
    );
  });

  it('produces byte-identical output for the same fields', () => {
    const fields = {
      whatWasChanged: ['One.'],
      whyWasItChanged: 'A reason.',
      ticketId: 'ref-30',
    };

    expect(FieldsRendering.of(fields)).toBe(FieldsRendering.of(fields));
  });
});

describe('buildPullRequestBody output', () => {
  it('builds a body the schema accepts and the validator passes', () => {
    const body = buildPullRequestBody({
      whatWasChanged: ['One.'],
      whyWasItChanged: 'A reason.',
      otsMaterials: 'Proof.',
      ticketId: 'ref-30',
      ticketUrl: 'https://tracker.example.com/browse/ref-30',
    });

    expect(pullRequestBody.schema.safeParse(body).success).toBe(true);
    expect(validatePullRequestBody(body)).toEqual({ ok: true, problems: [] });
    expect(body.blocks.map((block) => block.kind)).toEqual([
      'whatWasChanged',
      'whyWasItChanged',
      'otsMaterials',
      'ticketLink',
    ]);
  });

  it('parses a built body back to the fields it was built from', () => {
    const body = buildPullRequestBody({
      whatWasChanged: ['One.', 'Two.'],
      whyWasItChanged: 'A reason.',
      otsMaterials: 'Proof.',
      ticketId: 'ref-30',
      ticketUrl: 'https://tracker.example.com/browse/ref-30',
    });

    expect(parsePullRequestBody(renderPullRequestBody(body))).toEqual(body);
  });
});

describe('buildPullRequestBody on bad fields', () => {
  it('throws on fields that break the schema rather than building part of a body', () => {
    expect(() =>
      buildPullRequestBody({ whatWasChanged: [], whyWasItChanged: 'x' }),
    ).toThrow();
    expect(() =>
      buildPullRequestBody({
        whatWasChanged: ['a', 'b', 'c', 'd', 'e', 'f'],
        whyWasItChanged: 'x',
      }),
    ).toThrow();
    expect(() =>
      buildPullRequestBody({
        whatWasChanged: ['x'.repeat(257)],
        whyWasItChanged: 'x',
      }),
    ).toThrow();
    expect(() =>
      buildPullRequestBody({
        whatWasChanged: ['a'],
        whyWasItChanged: 'x',
        ticketUrl: 'not a url',
      }),
    ).toThrow();
  });
});

describe('buildPullRequestBody with fields padded by whitespace', () => {
  it('renders a trailing space on a reason, a bullet and a ticket id as flight-rules does', () => {
    expect(
      FieldsRendering.of({
        whatWasChanged: [' One. '],
        whyWasItChanged: 'A reason. ',
        otsMaterials: 'Proof.',
        ticketId: 'ref-1 ',
      }),
    ).toBe(
      '## What Was Changed\n\n-  One. \n\n## Why Was It Changed\n\nA reason. \n\n## OTS Materials\n\n<details><summary>Click to expand</summary>\n\nProof.\n\n</details>\n\n## Ticket Link\n\n- ref-1 ',
    );
  });

  it('renders a reason that ends in a newline, before another section and last', () => {
    expect(
      FieldsRendering.of({
        whatWasChanged: ['One.'],
        whyWasItChanged: 'A reason.\n',
        otsMaterials: 'Proof.',
      }),
    ).toBe(
      '## What Was Changed\n\n- One.\n\n## Why Was It Changed\n\nA reason.\n\n\n## OTS Materials\n\n<details><summary>Click to expand</summary>\n\nProof.\n\n</details>',
    );
    expect(
      FieldsRendering.of({
        whatWasChanged: ['One.'],
        whyWasItChanged: 'A reason.\n',
      }),
    ).toBe(
      '## What Was Changed\n\n- One.\n\n## Why Was It Changed\n\nA reason.\n',
    );
  });

  it('renders padded OTS Materials as flight-rules does', () => {
    expect(
      FieldsRendering.of({
        whatWasChanged: ['One.'],
        whyWasItChanged: 'A reason.',
        otsMaterials: 'Proof. \n',
      }),
    ).toBe(
      '## What Was Changed\n\n- One.\n\n## Why Was It Changed\n\nA reason.\n\n## OTS Materials\n\n<details><summary>Click to expand</summary>\n\nProof. \n\n\n</details>',
    );
  });
});
