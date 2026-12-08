import { describe, expect, it } from 'vitest';

import { parseLayeredBody } from '#src/bodies/layered-body/layered-body-parser.js';
import { validateLayeredBody } from '#src/bodies/layered-body/layered-body-validator.js';

const required =
  '## Problem Statement\n\nA problem.\n\n## Solution\n\nA solution.\n\n## Acceptance Criteria\n\n- [ ] A condition.\n\n';

describe('validateLayeredBody', () => {
  it('accepts a body with the required sections', () => {
    expect(validateLayeredBody(parseLayeredBody(required))).toEqual({
      ok: true,
      problems: [],
    });
  });

  it('names each missing required section', () => {
    const result = validateLayeredBody(
      parseLayeredBody('## Solution\n\nA solution.\n'),
    );

    expect(result.ok).toBe(false);
    expect(result.problems.map(({ section }) => section)).toEqual([
      'problemStatement',
      'acceptanceCriteria',
    ]);
  });

  it('names an acceptance-criteria list with no items', () => {
    const result = validateLayeredBody(
      parseLayeredBody(
        '## Problem Statement\n\nA.\n\n## Solution\n\nB.\n\n## Acceptance Criteria\n\nIt should work.\n',
      ),
    );

    expect(result.problems).toEqual([
      {
        section: 'acceptanceCriteria',
        message: expect.stringContaining('no checklist items'),
      },
    ]);
  });

  it('names malformed LLM Context YAML', () => {
    const result = validateLayeredBody(
      parseLayeredBody(
        `${required}<details>\n<summary>LLM Context</summary>\n<!-- flight-rules:metadata -->\n\n\`\`\`yaml\nsize: [unclosed\n\`\`\`\n\n</details>\n`,
      ),
    );

    expect(result.problems.map(({ section }) => section)).toEqual(['metadata']);
  });

  it('reports a body written before the format as problems, not an exception', () => {
    const body = parseLayeredBody(
      'Something broke.\n\n## Steps\n\n1. Click.\n',
    );
    const result = validateLayeredBody(body);

    expect(result.ok).toBe(false);
    expect(result.problems.map(({ section }) => section)).toEqual([
      'problemStatement',
      'solution',
      'acceptanceCriteria',
    ]);
  });

  it('names the blocks of an empty body', () => {
    const result = validateLayeredBody(parseLayeredBody(''));

    expect(result.problems.map(({ section }) => section)).toContain('blocks');
  });
});

describe('validateLayeredBody after an edit', () => {
  it('judges an edit that empties the checklist as the rendered body', () => {
    const body = parseLayeredBody(required);

    body.acceptanceCriteriaItems = [];

    expect(validateLayeredBody(body).problems).toEqual([
      {
        section: 'acceptanceCriteria',
        message: expect.stringContaining('no checklist items'),
      },
    ]);
  });

  it('does not report malformed YAML that an edit replaces', () => {
    const body = parseLayeredBody(
      `${required}<details>\n<summary>LLM Context</summary>\n<!-- flight-rules:metadata -->\n\n\`\`\`yaml\nsize: [unclosed\n\`\`\`\n\n</details>\n`,
    );

    body.metadata = { size: 'epic' };

    expect(
      validateLayeredBody(body).problems.map(({ section }) => section),
    ).not.toContain('metadata');
  });

  it('accepts a checklist item added to an empty Acceptance Criteria', () => {
    const source =
      '## Problem Statement\n\nA problem.\n\n## Solution\n\nA solution.\n\n## Acceptance Criteria\n\n';
    const body = parseLayeredBody(source);

    expect(validateLayeredBody(body).problems.map((p) => p.section)).toEqual([
      'acceptanceCriteria',
    ]);

    body.acceptanceCriteriaItems.push({ text: 'a', done: false });

    expect(validateLayeredBody(body)).toEqual({ ok: true, problems: [] });
  });

  it('still rejects a block of the wrong shape', () => {
    const body = parseLayeredBody(required);
    const [first] = body.blocks;

    if (first === undefined) throw new Error('fixture has no blocks');
    Object.assign(first, { kind: 'nonsense' });

    expect(validateLayeredBody(body).ok).toBe(false);
  });
});

describe('validateLayeredBody on a malformed value', () => {
  it.each([
    [
      'a body with no checklist items view',
      {
        format: 'layered-body',
        blocks: [
          {
            kind: 'acceptanceCriteria',
            markdown: '## Acceptance Criteria\n- [ ] a\n',
          },
        ],
        sections: {},
      },
      'acceptanceCriteriaItems',
    ],
    ['a body with no blocks', { format: 'layered-body' }, 'blocks'],
    ['null', null, 'body'],
  ])('reports %s as a problem and does not throw', (_name, value, section) => {
    // SAFETY: the test feeds values the type forbids on purpose.
    const result = validateLayeredBody(value as never);

    expect(result.ok).toBe(false);
    expect(result.problems.map((problem) => problem.section)).toContain(
      section,
    );
  });
});

describe('validateLayeredBody closing hashes', () => {
  it('accepts required headings written with closing hashes, byte for byte', () => {
    const closed =
      '## Problem Statement ##\n\nA problem.\n\n## Solution ##\n\nA solution.\n\n## Acceptance Criteria ##\n\n- [ ] A condition.\n\n';
    const parsed = parseLayeredBody(closed);

    expect(parsed.blocks.map((block) => block.kind)).toEqual([
      'problemStatement',
      'solution',
      'acceptanceCriteria',
    ]);
    expect(validateLayeredBody(parsed)).toEqual({ ok: true, problems: [] });
    expect(parsed.blocks.map((block) => block.markdown).join('')).toBe(closed);
  });
});
