import { describe, expect, it } from 'vitest';

import { BodyFixtures } from '#src/bodies/__tests__/support/body-fixtures.js';
import { pullRequestBody } from '#src/bodies/pull-request-body.js';
import { PullRequestBodyGenerator } from '#src/bodies/pull-request-body/__tests__/support/pull-request-body-generator.js';
import { parsePullRequestBody } from '#src/bodies/pull-request-body/pull-request-body-parser.js';
import { renderPullRequestBody } from '#src/bodies/pull-request-body/pull-request-body-renderer.js';

const fixtures = await BodyFixtures.load(pullRequestBody);
const validFixtureSources = fixtures
  .filter((fixture) => fixture.valid)
  .map(({ file, body }) => ({
    file,
    source: pullRequestBody.schema
      .parse(body)
      .blocks.map((block) => block.markdown)
      .join(''),
  }));

const body = [
  '## What Was Changed\n\n- Add a retry to the upload client.\n- Log each failed attempt.\n\n',
  '## Why Was It Changed\n\nUploads failed on a flaky network.\n\n',
  '## OTS Materials\n\n<details><summary>Click to expand</summary>\n\nThe retry budget is three attempts.\n\n</details>\n\n',
  '## Ticket Link\n\n- [ref-12](https://tracker.example.com/browse/ref-12)\n',
].join('');

describe('parsePullRequestBody round trip', () => {
  it.each(validFixtureSources)(
    'returns the source of $file byte for byte',
    ({ source }) => {
      expect(renderPullRequestBody(parsePullRequestBody(source))).toBe(source);
    },
  );

  it('rebuilds the blocks and fields of every valid fixture, reading each field from its block', () => {
    for (const { file, body: fixture } of fixtures.filter((f) => f.valid)) {
      const { ticket, ...expected } = pullRequestBody.schema.parse(fixture);
      const source = expected.blocks.map((block) => block.markdown).join('');
      const hasTicketBlock = expected.blocks.some(
        (block) => block.kind === 'ticketLink',
      );

      if (hasTicketBlock) Object.assign(expected, { ticket });

      expect(parsePullRequestBody(source), file).toEqual(expected);
    }
  });
});

describe('parsePullRequestBody round trip on odd input', () => {
  it.each([
    ['CRLF line endings', body.replace(/\n/g, '\r\n')],
    ['trailing whitespace', body.replace(/\n/g, '  \t\n')],
    ['no final newline', body.trimEnd()],
    ['missing sections', '## Why Was It Changed\n\nOnly this.\n'],
    ['an unknown heading', `${body}## Appendix\n\nSomething else.\n`],
    ['an empty body', ''],
    ['whitespace only', '\n\n  \n'],
    ['a lone carriage return', 'a\rb\r\n## What Was Changed\r\r- text'],
    [
      'closing hashes on a heading',
      '## What Was Changed ##\n\n- a\n\n## Ticket Link #\n\n- ref-1\n',
    ],
    [
      'bullets and headings inside code fences',
      '## What Was Changed\n\n   ```md\n- not a bullet\n## Ticket Link\n   ```\n\n- real\n',
    ],
    [
      'a details block that is not OTS Materials',
      '## Why Was It Changed\n\n<details><summary>Logs</summary>\n\n## Not a section\n\n</details>\n',
    ],
  ])('returns the source byte for byte with %s', (_name, source) => {
    expect(renderPullRequestBody(parsePullRequestBody(source))).toBe(source);
  });
});

describe('parsePullRequestBody round trip on generated bodies', () => {
  it('returns 400 generated structured bodies byte for byte', () => {
    for (let seed = 1; seed <= 400; seed += 1) {
      const source = new PullRequestBodyGenerator(seed).structured();

      expect(
        renderPullRequestBody(parsePullRequestBody(source)),
        `seed ${seed}`,
      ).toBe(source);
    }
  });

  it('returns 400 generated tangled bodies byte for byte', () => {
    for (let seed = 1; seed <= 400; seed += 1) {
      const source = new PullRequestBodyGenerator(seed).tangled();

      expect(
        renderPullRequestBody(parsePullRequestBody(source)),
        `seed ${seed}`,
      ).toBe(source);
    }
  });

  it('keeps the joined block text equal to the source', () => {
    for (let seed = 1; seed <= 100; seed += 1) {
      const source = new PullRequestBodyGenerator(seed).structured();
      const joined = parsePullRequestBody(source)
        .blocks.map((block) => block.markdown)
        .join('');

      expect(joined, `seed ${seed}`).toBe(source);
    }
  });
});

describe('parsePullRequestBody fields', () => {
  it('derives every field from a full body', () => {
    const parsed = parsePullRequestBody(body);

    expect(parsed.blocks.map((block) => block.kind)).toEqual([
      'whatWasChanged',
      'whyWasItChanged',
      'otsMaterials',
      'ticketLink',
    ]);
    expect(parsed.whatWasChanged).toEqual([
      'Add a retry to the upload client.',
      'Log each failed attempt.',
    ]);
    expect(parsed.whyWasItChanged).toBe('Uploads failed on a flaky network.');
    expect(parsed.otsMaterials).toBe('The retry budget is three attempts.');
    expect(parsed.ticket).toEqual({
      id: 'ref-12',
      url: 'https://tracker.example.com/browse/ref-12',
    });
    expect(pullRequestBody.schema.safeParse(parsed).success).toBe(true);
  });
});

describe('parsePullRequestBody field reading', () => {
  it('reads the same fields from CRLF text', () => {
    const lf = parsePullRequestBody(body);
    const crlf = parsePullRequestBody(body.replace(/\n/g, '\r\n'));

    expect(crlf.whatWasChanged).toEqual(lf.whatWasChanged);
    expect(crlf.ticket).toEqual(lf.ticket);
    expect(crlf.otsMaterials).toBe(lf.otsMaterials);
    expect(crlf.whyWasItChanged).toBe(lf.whyWasItChanged);
  });

  it('reads a ticket as a link, a bare id or a bare url, with or without the bullet', () => {
    const ticketOf = (line: string) =>
      parsePullRequestBody(`## Ticket Link\n\n${line}\n`).ticket;

    expect(ticketOf('- [ref-1](https://tracker.example.com/ref-1)')).toEqual({
      id: 'ref-1',
      url: 'https://tracker.example.com/ref-1',
    });
    expect(ticketOf('- ref-1')).toEqual({ id: 'ref-1' });
    expect(ticketOf('- https://tracker.example.com/ref-1')).toEqual({
      url: 'https://tracker.example.com/ref-1',
    });
    expect(ticketOf('ref-1')).toEqual({ id: 'ref-1' });
    expect(ticketOf('')).toBeUndefined();
  });
});

describe('parsePullRequestBody block boundaries', () => {
  it('keeps a details block inside OTS Materials and its text as the field', () => {
    const parsed = parsePullRequestBody(
      '## OTS Materials\n\n<details><summary>Click to expand</summary>\n\n## inside\n\n```json\n{}\n```\n\n</details>\n',
    );

    expect(parsed.blocks).toHaveLength(1);
    expect(parsed.otsMaterials).toBe('## inside\n\n```json\n{}\n```');
  });

  it('reads OTS Materials without a details wrapper as the section text', () => {
    expect(
      parsePullRequestBody('## OTS Materials\n\nPlain proof.\n').otsMaterials,
    ).toBe('Plain proof.');
  });

  it('counts only top-level bullets outside code fences', () => {
    const parsed = parsePullRequestBody(
      '## What Was Changed\n\n- one\n* two\n+ three\n    - nested\n-not a bullet\n```\n- fenced\n```\n',
    );

    expect(parsed.whatWasChanged).toEqual(['one', 'two', 'three']);
  });

  it('keeps a section added on GitHub as an extra block', () => {
    const parsed = parsePullRequestBody(`${body}## Notes\n\nBy hand.\n`);

    expect(parsed.blocks.map((block) => block.kind)).toEqual([
      'whatWasChanged',
      'whyWasItChanged',
      'otsMaterials',
      'ticketLink',
      'extra',
    ]);
  });

  it('keeps a repeated named heading as an extra block', () => {
    const parsed = parsePullRequestBody(
      '## Why Was It Changed\n\nfirst\n\n## Why Was It Changed\n\nsecond\n',
    );

    expect(parsed.blocks.map((block) => block.kind)).toEqual([
      'whyWasItChanged',
      'extra',
    ]);
    expect(parsed.whyWasItChanged).toBe('first');
  });
});

describe('parsePullRequestBody on other inputs', () => {
  it('never throws on text that is not a body', () => {
    for (const source of [
      '',
      '\0  \u0000',
      '<details',
      '</details></details>',
      '```',
      '## OTS Materials\n\n<details>',
    ]) {
      expect(() => parsePullRequestBody(source)).not.toThrow();
    }
  });

  it('keeps a body written before the format as preamble and extra blocks', () => {
    const legacy =
      'Fixes the upload retry.\n\n## Testing\n\nRan the suite.\n\n## Notes\n\nNone.\n';
    const parsed = parsePullRequestBody(legacy);

    expect(parsed.blocks.map((block) => block.kind)).toEqual([
      'preamble',
      'extra',
      'extra',
    ]);
    expect(parsed.whatWasChanged).toEqual([]);
    expect(renderPullRequestBody(parsed)).toBe(legacy);
  });

  it('parses 200,000 characters of hostile lines in linear time', () => {
    for (const unit of [
      '<details\n',
      '## What Was Changed ##\n- a\n```\n',
      `## a${' '.repeat(1000)}b\r\n`,
      `-${' '.repeat(1000)}x\r\n`,
      '## OTS Materials\n<details><summary>Click to expand</summary>\n',
    ]) {
      const source = unit.repeat(Math.ceil(200_000 / unit.length));

      expect(renderPullRequestBody(parsePullRequestBody(source))).toBe(source);
    }
  }, 20_000);

  it('parses one 200,000-character bullet line of spaces and a stray carriage return', () => {
    const source = `## What Was Changed\n\n-${' '.repeat(200_000)}x\ry\n`;

    expect(renderPullRequestBody(parsePullRequestBody(source))).toBe(source);
  }, 20_000);
});

describe('parsePullRequestBody nested bullets', () => {
  it('reads only the top-level bullets of What Was Changed', () => {
    expect(
      parsePullRequestBody('## What Was Changed\n\n- a\n  - nested\n- b\n')
        .whatWasChanged,
    ).toEqual(['a', 'b']);
  });

  it('still reads a flat list, and a bullet with no item before it', () => {
    expect(
      parsePullRequestBody('## What Was Changed\n\n- a\n- b\n- c\n')
        .whatWasChanged,
    ).toEqual(['a', 'b', 'c']);
    expect(
      parsePullRequestBody('## What Was Changed\n\n  - first\n- b\n')
        .whatWasChanged,
    ).toEqual(['first', 'b']);
  });
});
