import { describe, expect, it } from 'vitest';

import { BodyFixtures } from '#src/bodies/__tests__/support/body-fixtures.js';
import { InlineDetailsCases } from '#src/bodies/__tests__/support/inline-details-cases.js';
import { LayeredBodyGenerator } from '#src/bodies/layered-body/__tests__/support/layered-body-generator.js';
import { layeredBody } from '#src/bodies/layered-body.js';
import { parseLayeredBody } from '#src/bodies/layered-body/layered-body-parser.js';
import { renderLayeredBody } from '#src/bodies/layered-body/layered-body-renderer.js';

const fixtures = await BodyFixtures.load(layeredBody);
const validFixtureSources = fixtures
  .filter((fixture) => fixture.valid)
  .map(({ file, body }) => ({
    file,
    source: layeredBody.schema
      .parse(body)
      .blocks.map((block) => block.markdown)
      .join(''),
  }));

const ticket = [
  '## Problem Statement\n\nUsers lose their place.\n\n',
  '## Solution\n\nKeep the offset.\n\n',
  '## Acceptance Criteria\n\n- [ ] Survives a reload.\n- [x] A test covers it.\n\n',
  '## High-level technical writeup\n\n**Context:** epic #12\n\nStore it.\n\n### Decisions\n\n- Session storage.\n\n### Deferred\n\n- Sync.\n\n',
  '<details><summary>Guided Walkthrough</summary>\n\n1. Read it.\n\n</details>\n\n',
  '<details>\n<summary>LLM Context</summary>\n<!-- flight-rules:metadata -->\n\n```yaml\nsize: ticket\n```\n\n</details>\n',
].join('');

describe('parseLayeredBody round trip', () => {
  it.each(validFixtureSources)(
    'returns the source of $file byte for byte',
    ({ source }) => {
      expect(renderLayeredBody(parseLayeredBody(source))).toBe(source);
    },
  );

  it('rebuilds the blocks of every valid fixture from their joined text', () => {
    for (const { body } of fixtures.filter((fixture) => fixture.valid)) {
      const expected = layeredBody.schema.parse(body);
      const source = expected.blocks.map((block) => block.markdown).join('');

      expect(parseLayeredBody(source).blocks).toEqual(expected.blocks);
    }
  });

  it.each([
    ['CRLF line endings', ticket.replace(/\n/g, '\r\n')],
    ['trailing whitespace', ticket.replace(/\n/g, '  \t\n')],
    ['no final newline', ticket.trimEnd()],
    ['missing sections', '## Solution\n\nOnly this.\n'],
    ['an unknown heading', `${ticket}## Appendix\n\nSomething else.\n`],
    ['an empty body', ''],
    ['whitespace only', '\n\n  \n'],
    ['a lone carriage return', 'a\rb\r\n## Solution\r\rtext'],
    [
      'headings inside code fences',
      '## Notes\n\n```md\n## Solution\n### Decisions\n```\n\n~~~\n## Problem Statement\n~~~\n',
    ],
    [
      'details blocks that are not the format',
      '## Solution\n\n<details><summary>Logs</summary>\n\n## Not a section\n\n</details>\n',
    ],
  ])('returns the source byte for byte with %s', (_name, source) => {
    expect(renderLayeredBody(parseLayeredBody(source))).toBe(source);
  });

  it('returns 400 generated structured bodies byte for byte', () => {
    for (let seed = 1; seed <= 400; seed += 1) {
      const source = new LayeredBodyGenerator(seed).structured();

      expect(renderLayeredBody(parseLayeredBody(source)), `seed ${seed}`).toBe(
        source,
      );
    }
  });

  it('returns 400 generated tangled bodies byte for byte', () => {
    for (let seed = 1; seed <= 400; seed += 1) {
      const source = new LayeredBodyGenerator(seed).tangled();

      expect(renderLayeredBody(parseLayeredBody(source)), `seed ${seed}`).toBe(
        source,
      );
    }
  });

  it('keeps the joined block text equal to the source', () => {
    for (let seed = 1; seed <= 100; seed += 1) {
      const source = new LayeredBodyGenerator(seed).structured();
      const joined = parseLayeredBody(source)
        .blocks.map((block) => block.markdown)
        .join('');

      expect(joined, `seed ${seed}`).toBe(source);
    }
  });
});

describe('parseLayeredBody views', () => {
  it('derives every view from a full ticket', () => {
    const parsed = parseLayeredBody(ticket);

    expect(parsed.blocks.map((block) => block.kind)).toEqual([
      'problemStatement',
      'solution',
      'acceptanceCriteria',
      'technicalWriteup',
      'guidedWalkthrough',
      'metadata',
    ]);
    expect(parsed.sections).toEqual({
      problemStatement: 'Users lose their place.',
      solution: 'Keep the offset.',
      acceptanceCriteria: '- [ ] Survives a reload.\n- [x] A test covers it.',
      technicalWriteup:
        '**Context:** epic #12\n\nStore it.\n\n### Decisions\n\n- Session storage.\n\n### Deferred\n\n- Sync.',
      guidedWalkthrough: '1. Read it.',
    });
    expect(parsed.acceptanceCriteriaItems).toEqual([
      { text: 'Survives a reload.', done: false },
      { text: 'A test covers it.', done: true },
    ]);
    expect(parsed.technicalWriteup).toEqual({
      context: 'epic #12',
      subsections: [
        { heading: 'Decisions', markdown: '- Session storage.' },
        { heading: 'Deferred', markdown: '- Sync.' },
      ],
    });
    expect(parsed.metadata).toEqual({ size: 'ticket' });
    expect(parsed.level).toBe('ticket');
    expect(layeredBody.schema.safeParse(parsed).success).toBe(true);
  });
});

describe('parseLayeredBody on other inputs', () => {
  it('reads the same views from CRLF text, with the text itself unchanged', () => {
    const lf = parseLayeredBody(ticket);
    const crlf = parseLayeredBody(ticket.replace(/\n/g, '\r\n'));
    expect(JSON.stringify(crlf.sections).replaceAll('\\r\\n', '\\n')).toBe(
      JSON.stringify(lf.sections),
    );
    expect(crlf.acceptanceCriteriaItems).toEqual(lf.acceptanceCriteriaItems);
    expect(
      JSON.stringify(crlf.technicalWriteup).replaceAll('\\r\\n', '\\n'),
    ).toBe(JSON.stringify(lf.technicalWriteup));
    expect(crlf.metadata).toEqual(lf.metadata);
  });

  it('parses markdown read back from Jira, which has no LLM Context block', () => {
    const fromJira = ticket.slice(0, ticket.indexOf('<details>\n<summary>LLM'));
    const parsed = parseLayeredBody(fromJira);

    expect(parsed.blocks.map((block) => block.kind)).not.toContain('metadata');
    expect(parsed.metadata).toBeUndefined();
    expect(parsed.level).toBeUndefined();
    expect(parsed.sections.guidedWalkthrough).toBe('1. Read it.');
    expect(layeredBody.schema.safeParse(parsed).success).toBe(true);
    expect(renderLayeredBody(parsed)).toBe(fromJira);
  });
});

describe('parseLayeredBody block boundaries', () => {
  it('ignores headings and checklist items inside code fences', () => {
    const parsed = parseLayeredBody(
      '## Acceptance Criteria\n\n```md\n## Solution\n- [ ] not an item\n```\n\n- [ ] a real item\n',
    );

    expect(parsed.blocks.map((block) => block.kind)).toEqual([
      'acceptanceCriteria',
    ]);
    expect(parsed.acceptanceCriteriaItems).toEqual([
      { text: 'a real item', done: false },
    ]);
  });

  it('keeps a nested details block inside the section that holds it', () => {
    const parsed = parseLayeredBody(
      '## Solution\n\n<details><summary>Logs</summary>\n\n## inner\n\n</details>\n\nafter\n',
    );

    expect(parsed.blocks).toHaveLength(1);
    expect(parsed.sections.solution).toContain('after');
  });

  it('keeps a repeated named heading as an extra block', () => {
    const parsed = parseLayeredBody(
      '## Solution\n\nfirst\n\n## Solution\n\nsecond\n',
    );

    expect(parsed.blocks.map((block) => block.kind)).toEqual([
      'solution',
      'extra',
    ]);
    expect(parsed.sections.solution).toBe('first');
  });

  it('keeps text after a details block as an extra block without a heading', () => {
    const parsed = parseLayeredBody(
      '<details><summary>Guided Walkthrough</summary>\n\nsteps\n\n</details>\n\nstray text\n',
    );

    expect(parsed.blocks.map((block) => block.kind)).toEqual([
      'guidedWalkthrough',
      'extra',
    ]);
    expect(parsed.blocks[1]?.heading).toBeUndefined();
  });

  it('never throws on text that is not a body', () => {
    for (const source of [
      '',
      '\0  \u0000',
      '<details',
      '</details></details>',
      '```',
      '<details>\n<summary>LLM Context</summary>\n```yaml\n: : :\n```\n</details>',
    ]) {
      expect(() => parseLayeredBody(source)).not.toThrow();
    }
  });
});

describe('parseLayeredBody on a body written before the format', () => {
  const legacy =
    'Users cannot log in on Safari.\n\n## Steps\n\n1. Open the page\n2. Click log in\n\n## Expected\n\nThey are logged in.\n';

  it('keeps every byte as preamble and extra blocks', () => {
    const parsed = parseLayeredBody(legacy);

    expect(parsed.blocks.map((block) => block.kind)).toEqual([
      'preamble',
      'extra',
      'extra',
    ]);
    expect(parsed.acceptanceCriteriaItems).toEqual([]);
    expect(renderLayeredBody(parsed)).toBe(legacy);
  });
});

describe('parseLayeredBody with details tags in inline code', () => {
  const bodyWith = (inner: string): string =>
    InlineDetailsCases.wrap(
      '## High-level technical writeup\n\nW\n\n',
      'Guided Walkthrough',
      inner,
    );

  it.each(InlineDetailsCases.ALL)(
    'splits out the Guided Walkthrough with %s',
    (_name, inner) => {
      const source = bodyWith(inner);
      const parsed = parseLayeredBody(source);

      expect(parsed.blocks.map((block) => block.kind)).toEqual([
        'technicalWriteup',
        'guidedWalkthrough',
      ]);
      expect(parsed.sections.guidedWalkthrough).toBe(inner);
      expect(parsed.sections.technicalWriteup).toBe('W');
      expect(renderLayeredBody(parsed)).toBe(source);
    },
  );

  it('still counts a real nested block after a stray backtick', () => {
    const inner =
      'A lone ` mark.\n\n<details><summary>More</summary>\n\nx\n\n</details>';
    const source = bodyWith(inner);
    const parsed = parseLayeredBody(source);

    expect(parsed.sections.guidedWalkthrough).toBe(inner);
    expect(renderLayeredBody(parsed)).toBe(source);
  });
});
